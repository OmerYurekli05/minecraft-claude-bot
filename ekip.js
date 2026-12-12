// Ekip yöneticisi: şef bot (Claude) 1-10 yardımcı botu ayrı süreçler olarak başlatır,
// onlara meslek verir ve orkestra şefi gibi yönetir. Şefin kendi verdiği kararlar:
//  - Gece vardiyası: işçileri köy nöbetine çağırır, sabah işlerine yollar
//  - Alarm/baskın: birkaç bot aynı anda savaşıyorsa ya da baskın başladıysa herkesi sıcak noktaya toplar
//  - Yardım: zor durumdaki arkadaşına en yakın boştaki botu yollar
//  - Dinlenme ve nöbet devri: yaralıyı geri çeker, bölgesine başka birini koyar
//  - Paylaşım: aç olana yemek, kazmasız madenciye kazma/odun götürtür
//  - İhtiyaca göre meslek: köy korumasızsa bekçi, yemek azsa çiftçi, odun bitince oduncu atar
//  - Takılma: uzun süre kıpırdamayan botu kurtarır, olmazsa yeniden başlatır
//  - Uyku: biri yatınca ekibi de yatırmaya çalışır ki gece atlanabilsin
//  - Sabah brifingi, karar günlüğü, ekibi kaydedip geri yükleme
// Senin "ekip görev" ya da isimle verdiğin meslekler kilitlidir; şef onları kendi kafasına göre değiştirmez.
const { fork } = require('child_process')
const path = require('path')
const fs = require('fs')

const MAX = 10
const SAVE_FILE = path.join(__dirname, 'ekip-durum.json')
const ROLE_TEXT = {
  bekci: 'bekçi', oduncu: 'oduncu', madenci: 'madenci', ciftci: 'çiftçi',
  muhafiz: 'muhafız', gezgin: 'gezgin', takip: 'takipçi', dur: 'bekliyor', dinlen: 'dinleniyor', uyu: 'uyuyor'
}
const ROLE_ALIASES = {
  bekçi: 'bekci', bekci: 'bekci', koruma: 'bekci', nöbetçi: 'bekci', nobetci: 'bekci', asker: 'bekci', köy: 'bekci', koy: 'bekci',
  oduncu: 'oduncu', odun: 'oduncu',
  madenci: 'madenci', maden: 'madenci',
  çiftçi: 'ciftci', ciftci: 'ciftci', çiftci: 'ciftci', tarla: 'ciftci', tarım: 'ciftci', tarim: 'ciftci',
  muhafız: 'muhafiz', muhafiz: 'muhafiz', koru: 'muhafiz', bodyguard: 'muhafiz',
  gezgin: 'gezgin', gez: 'gezgin',
  takip: 'takip', takipçi: 'takip', takipci: 'takip'
}
// "ekip kur" ile gelen varsayılan meslek dağılımı (sırayla)
const PLAN = ['bekci', 'oduncu', 'bekci', 'ciftci', 'madenci', 'bekci', 'oduncu', 'muhafiz', 'bekci', 'madenci']
const TOUGH_MOBS = new Set(['ravager', 'vindicator', 'evoker', 'witch', 'pillager', 'creeper', 'breeze', 'wither_skeleton'])
const RAID_MOBS = new Set(['ravager', 'vindicator', 'evoker', 'pillager'])
const ORE_WORDS = { kömür: 'komur', komur: 'komur', demir: 'demir', bakır: 'bakir', bakir: 'bakir', altın: 'altin', altin: 'altin', elmas: 'elmas', redstone: 'redstone', lapis: 'lapis', zümrüt: 'zumrut', zumrut: 'zumrut' }
// Geçici görevlerin önceliği: yüksek olan alçak olanın üstüne yazar, kalkınca asıl meslek geri gelir
const OVERRIDE_PRI = { gece: 1, alarm: 2, nobet: 2, uyku: 3, dinlen: 4 }
const WORK_ROLES = ['oduncu', 'madenci', 'ciftci', 'gezgin']

const T = {
  roleCooldown: 5 * 60000, // aynı botun mesleği otomatik olarak en sık bu kadar sürede bir değişir
  balanceEvery: 60000, // ihtiyaç değerlendirmesi
  balanceGap: 90000, // iki otomatik meslek değişikliği arası
  alarmCalm: 45000, // bu kadar süre sakin kalırsa alarm biter
  stuckAfter: 180000, // bu kadar süre kıpırdamazsa takıldı say
  shareCooldown: 2 * 60000,
  restHp: 8, // bu canın altında dinlenmeye çek
  backHp: 16, // bu cana gelince işine dön
  restMax: 4 * 60000, // en uzun dinlenme
  staleStatus: 15000 // bu kadar süredir durum gelmeyen bot çevrimdışı sayılır
}

function createEkip ({ say, log, config, prefix, getBot, getHome, getDepot, onAlarm }) {
  // Güvenlik ayarları (varsayılan kapalı): odun kesme ve sandık kullanma
  const ALLOW_WOOD = !!(config && config.odunKes === true)
  const ALLOW_CHEST = !!(config && config.sandikKullan === true)
  // Varsayılan kadro: herkes bekçi. config.karisikKadro true ise karışık meslekler (odun kapalıysa oduncu yerine bekçi)
  const plan = !(config && config.karisikKadro === true)
    ? ['bekci']
    : (ALLOW_WOOD ? PLAN : PLAN.map(r => r === 'oduncu' ? 'bekci' : r))
  const members = new Map() // name -> member
  let village = null // { center: {x,y,z}, radius }
  let depot = null
  let auto = true
  let nightShift = false
  let alarm = null // { since, pos, lastTrigger, reason }
  let raidActive = false
  let wasNight = false
  let lastBalance = Date.now()
  let lastAutoChange = 0
  let morningSnapshot = {}
  const humansSleeping = new Set()
  const decisions = [] // karar günlüğü: { at, text }
  const shareTimes = {}
  let launchChain = Promise.resolve()
  let lastAnnounce = 0
  const announced = {}
  let saveTimer = null

  const pos3 = (p) => p && { x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z) }
  const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
  const roleText = (r) => ROLE_TEXT[r] || r || '?'
  const list = () => [...members.values()].filter(m => !m.dismissed)
  const baseRole = (m) => m.override ? m.override.saved.role : m.role
  const fmt = (o) => Object.entries(o).map(([k, v]) => `${v} ${k}`).join(', ') || 'yok'

  // Şefin chat'i doldurmaması için duyurular seyreltilir; kararların hepsi günlüğe yazılır
  function announce (key, text, perKeyMs = 60000) {
    const now = Date.now()
    if (announced[key] && now - announced[key] < perKeyMs) return false
    if (now - lastAnnounce < 5000) return false
    announced[key] = now
    lastAnnounce = now
    say(text)
    return true
  }
  function decide (text, key, perKeyMs) {
    decisions.push({ at: Date.now(), text })
    if (decisions.length > 30) decisions.shift()
    log('Şef kararı:', text)
    if (key) announce(key, text, perKeyMs)
  }

  // ---------- Süreç yönetimi ----------
  function freeName () {
    for (let i = 1; i <= MAX; i++) {
      const n = prefix + i
      if (!members.has(n)) return n
    }
    return null
  }

  function spawn (role, args = {}, extra = {}) {
    if (members.size >= MAX) return null
    const name = freeName()
    if (!name) return null
    const m = {
      name, role, args, pinned: false, override: null, status: null, child: null, dismissed: false,
      restarts: 0, helpUntil: 0, online: false, totals: {}, lastRoleChange: 0, stuck: null, ...extra
    }
    members.set(name, m)
    queueLaunch(m)
    scheduleSave()
    return m
  }

  // Sunucu aynı IP'den hızlı bağlantıları atabildiği için botları 5 sn arayla sokar
  function queueLaunch (m) {
    launchChain = launchChain.then(async () => {
      if (m.dismissed || m.child) return
      launch(m)
      await new Promise(r => setTimeout(r, 5000))
    }).catch(e => log('Ekip başlatma hatası:', e.message))
  }

  function launch (m) {
    const child = fork(path.join(__dirname, 'bot.js'), [], {
      env: { ...process.env, EKIP_NAME: m.name, EKIP_ROLE: JSON.stringify({ role: m.role, args: m.args }) },
      stdio: ['ignore', 'inherit', 'inherit', 'ipc']
    })
    m.child = child
    child.on('message', (msg) => { try { onMessage(m, msg) } catch (e) { log('Ekip mesaj hatası:', e.message) } })
    child.on('exit', (code) => {
      m.child = null
      m.online = false
      if (m.dismissed) { members.delete(m.name); return }
      if (m.restarts++ < 5) {
        log(`${m.name} kapandı (kod ${code}), 15 sn sonra yeniden başlatıyorum.`)
        setTimeout(() => queueLaunch(m), 15000)
      } else {
        members.delete(m.name)
        announce('crash_' + m.name, `${m.name} çok kez çöktü, ekipten çıkardım.`, 0)
        scheduleSave()
      }
    })
  }

  function order (m, msg) {
    if (m.child && m.child.connected) {
      try { m.child.send(msg) } catch (e) {}
    }
  }

  // ---------- Meslek değiştirme katmanları ----------
  function setRole (m, role, args = {}) {
    m.role = role
    m.args = args
    order(m, { type: 'role', role, args })
  }

  // Kullanıcının verdiği meslek: geçici görevleri siler ve kilitlenir
  function userSetRole (m, role, args, pin = true) {
    if (m.coveringFor) m.coveringFor = null
    m.override = null
    m.pinned = pin
    setRole(m, role, args)
    scheduleSave()
  }

  // Şefin kendi kararıyla kalıcı meslek değişikliği (kilitliye ve geçici görevdekine dokunmaz)
  function autoSetRole (m, role, args, why) {
    const now = Date.now()
    if (!auto || m.pinned || m.override || now - m.lastRoleChange < T.roleCooldown) return false
    m.lastRoleChange = now
    lastAutoChange = now
    setRole(m, role, args)
    decide(`${m.name} artık ${roleText(role)}: ${why}`, 'auto_' + m.name, 0)
    scheduleSave()
    return true
  }

  function pushOverride (m, kind, role, args) {
    if (m.override && OVERRIDE_PRI[m.override.kind] > OVERRIDE_PRI[kind]) return false
    if (m.override && m.override.kind === kind && m.role === role) { setRole(m, role, args); return true }
    const saved = m.override ? m.override.saved : { role: m.role, args: m.args }
    m.override = { kind, saved }
    setRole(m, role, args)
    return true
  }

  function popOverride (m, kind) {
    if (!m.override || m.override.kind !== kind) return false
    const s = m.override.saved
    // Gece hâlâ sürüyorsa işçi asıl işine değil, bir alttaki gece nöbetine döner
    if (kind !== 'gece' && nightShift && !m.pinned && WORK_ROLES.includes(s.role)) {
      m.override = { kind: 'gece', saved: s }
      setRole(m, 'bekci', village ? { center: village.center, radius: village.radius } : {})
      return true
    }
    m.override = null
    setRole(m, s.role, s.args)
    return true
  }

  function dismiss (m) {
    m.dismissed = true
    if (!m.child) { members.delete(m.name); scheduleSave(); return }
    order(m, { type: 'quit' })
    const c = m.child
    setTimeout(() => { try { c.kill() } catch (e) {} }, 4000)
    scheduleSave()
  }

  function killAll () {
    for (const m of members.values()) {
      m.dismissed = true
      try { m.child && m.child.kill() } catch (e) {}
    }
  }
  process.on('exit', killAll)
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => { saveNow(false); killAll(); process.exit(0) })
  }

  // ---------- Meslek argümanları, bölgeler ----------
  function argsFor (role, ctx) {
    const center = ctx.center || village?.center
    switch (role) {
      case 'ciftci': return { center: village?.center || center, radius: ctx.radius || 12 }
      case 'muhafiz': case 'takip': return { owner: ctx.owner }
      case 'madenci': return { ore: ctx.ore || 'komur', count: 8 }
      case 'oduncu': return { count: 16 }
      case 'bekci': return { center, radius: 12 }
      default: return {}
    }
  }

  // Bekçileri köyün etrafına eşit aralıklı bölgelere dağıt (saat kadranı gibi)
  function assignGuards () {
    if (!village) return []
    const guards = list().filter(m => m.role === 'bekci' && !(m.override && m.override.kind === 'alarm'))
    const c = village.center
    const r = village.radius
    guards.forEach((m, i) => {
      let center = c
      let radius = r
      if (guards.length > 1) {
        const a = (2 * Math.PI * i) / guards.length
        center = { x: Math.round(c.x + Math.cos(a) * r * 0.55), y: c.y, z: Math.round(c.z + Math.sin(a) * r * 0.55) }
        radius = Math.max(8, Math.round(r * 0.6))
      }
      setRole(m, 'bekci', { center, radius })
    })
    return guards
  }

  // Oduncu ve madencilere köyün dışında farklı yönlerde çalışma bölgeleri ver ki aynı ağaca saldırmasınlar
  function assignZones () {
    if (!village) return
    const workers = list().filter(m => ['oduncu', 'madenci'].includes(baseRole(m)))
    const c = village.center
    const ring = village.radius + 40 // kazı yasağı bölgesinin (yarıçap+20) dışında
    workers.forEach((m, i) => {
      const a = (2 * Math.PI * i) / Math.max(1, workers.length) + Math.PI / 8
      const zone = { x: Math.round(c.x + Math.cos(a) * ring), y: c.y, z: Math.round(c.z + Math.sin(a) * ring) }
      if (m.override) m.override.saved.args = { ...m.override.saved.args, zone }
      else setRole(m, m.role, { ...m.args, zone })
    })
  }

  function reorganize () {
    if (village) for (const m of list()) order(m, { type: 'village', village }) // köy değiştiyse kazı yasağı bölgesi de değişsin
    assignGuards()
    assignZones()
    scheduleSave()
  }

  function direction (center) {
    if (!village) return ''
    const dx = center.x - village.center.x
    const dz = center.z - village.center.z
    if (Math.abs(dx) < 3 && Math.abs(dz) < 3) return 'merkez'
    const ang = Math.atan2(dz, dx) * 180 / Math.PI // +x doğu, +z güney
    const names = ['doğu', 'güneydoğu', 'güney', 'güneybatı', 'batı', 'kuzeybatı', 'kuzey', 'kuzeydoğu']
    return names[Math.round(((ang + 360) % 360) / 45) % 8]
  }

  const safePlace = () => depot || pos3(getHome && getHome()) || village?.center || pos3(getBot()?.entity?.position)

  // ---------- İşçilerden gelen mesajlar ----------
  function onMessage (m, msg) {
    switch (msg.type) {
      case 'hello': break
      case 'spawn':
        m.online = true
        m.restarts = 0 // sağlıklı girdi; çökme sayacını sıfırla
        m.lastRoleChange = Date.now() // yeni gelen bota ilk 5 dakika otomatik meslek değişikliği yapma
        m.farNoted = false
        log(`${m.name} sunucuya girdi (${m.role}).`)
        if (depot) order(m, { type: 'depot', pos: depot })
        if (village) order(m, { type: 'village', village })
        order(m, { type: 'role', role: m.role, args: m.args })
        break
      case 'status': m.status = { ...msg, at: Date.now() }; m.online = true; break
      case 'offline': m.online = false; break
      case 'fight': m.lastFight = { pos: msg.pos, mob: msg.mob, at: Date.now() }; break
      case 'lowhp':
        decide(`${m.name} yaralı, geri çekiliyor.`, 'low_' + m.name, 60000)
        sendHelp(m, msg.pos, 'yaralı')
        break
      case 'dead':
        m.status = null // ölümden önceki can bilgisiyle (ör. can 3) dinlenme kararı verilmesin; yeni durum gelene kadar bekle
        decide(`${m.name} öldü. Eşyalarını alıp işine dönecek.`, 'dead_' + m.name, 60000)
        break
      case 'needtool':
        m.needToolAt = Date.now()
        if (!supplyTool(m)) {
          announce('tool_' + m.name, msg.guarding
            ? `${m.name}'in kazması yok. Kazma atarsanız madene iner, o zamana kadar köyde nöbet tutuyor.`
            : `${m.name} kazma istiyor. Biri kazma atabilir${ALLOW_CHEST ? ' ya da depoya koyabilir' : ''} mi?`, 10 * 60000)
        }
        break
      case 'noweapon': m.noWeapon = true; break
      case 'gotweapon':
        m.noWeapon = false
        decide(`${m.name} kılıcını kuşandı.`, 'gotweapon_' + m.name, 5 * 60000)
        break
      case 'gottool':
        m.needToolAt = null
        decide(`${m.name} kazmayı aldı, madene iniyor.`, 'gottool_' + m.name, 5 * 60000)
        break
      case 'full':
        announce('full_' + m.name, !ALLOW_CHEST
          ? `${m.name}'in çantası doldu. Topladıklarını almak için "${m.name.toLowerCase()} ver" ya da "bot ekip ver" deyin.`
          : depot
            ? `${m.name}'in çantası doldu ama depo sandığı dolu ya da ulaşılamıyor.`
            : `${m.name}'in çantası doldu. Bir sandık koyup "bot depo burası" deyin.`, 10 * 60000)
        break
      case 'nowood':
        decide(`${m.name} oduncu olamaz (odun kesmek kapalı), gezgin yaptım.`, 'nowood_' + m.name, 60 * 60000)
        m.role = 'gezgin'
        m.args = {}
        break
      case 'hungry':
        m.hungryAt = Date.now()
        if (!supplyFood(m)) announce('hungry_' + m.name, `${m.name} çok aç, ona biraz yemek atın ya da depoya yemek koyun.`, 10 * 60000)
        break
      case 'jobdone':
        m.totals[msg.kind] = (m.totals[msg.kind] || 0) + (msg.done || 0)
        log(`${m.name} işini bitirdi: ${msg.kind} ${msg.done}/${msg.count}`)
        break
      case 'shared': decide(`${m.name}, ${msg.to}'e ${msg.count} ${msg.what} verdi.`); break
      case 'sharefail': log(`${m.name}, ${msg.to}'e ${msg.what} veremedi.`); break
      case 'deposited': m.totals.depo = (m.totals.depo || 0) + (msg.count || 0); break
      case 'say': log(`${m.name} diyor ki:`, msg.text); break
      case 'pong': m.online = true; break
    }
  }

  // Zor durumdaki arkadaşa en yakın boştaki bekçiyi (yoksa herhangi birini) yolla
  function sendHelp (victim, pos, reason) {
    if (!pos || !auto) return
    const now = Date.now()
    const candidates = list()
      .filter(o => o !== victim && o.online && o.status && !o.status.fighting && o.helpUntil < now && o.role !== 'takip' &&
        o.role !== 'muhafiz' && o.role !== 'dinlen' && o.status.hp > 10 && d2(o.status.pos, pos) < 96)
      .sort((a, b) => (a.role === 'bekci' ? 0 : 1) - (b.role === 'bekci' ? 0 : 1) || d2(a.status.pos, pos) - d2(b.status.pos, pos))
    const helper = candidates[0]
    if (!helper) return
    helper.helpUntil = now + 45000
    order(helper, { type: 'goto', pos, radius: 8, ms: 40000 })
    decide(`${helper.name}, ${victim.name}'e yardıma git! (${reason})`, 'help_' + victim.name, 30000)
  }

  // ---------- Paylaşım: yemek ve alet ----------
  function canShare (key) {
    const now = Date.now()
    if (shareTimes[key] && now - shareTimes[key] < T.shareCooldown) return false
    shareTimes[key] = now
    return true
  }

  function findDonor (m, what, min) {
    if (!m.status) return null
    return list()
      .filter(o => o !== m && o.online && o.status && !o.status.fighting &&
        !['dinlen', 'muhafiz', 'takip', 'uyu'].includes(o.role) &&
        (o.status.inv?.[what] || 0) >= min && d2(o.status.pos, m.status.pos) < 64)
      .sort((a, b) => d2(a.status.pos, m.status.pos) - d2(b.status.pos, m.status.pos))[0]
  }

  function supplyFood (m) {
    if (!auto) return false
    const donor = findDonor(m, 'yemek', 6)
    if (!donor || !canShare('food_' + m.name)) return false
    const count = Math.min(8, Math.floor(donor.status.inv.yemek / 2))
    order(m, { type: 'receive', ms: 30000 })
    order(donor, { type: 'share', to: m.name, what: 'yemek', count })
    decide(`${donor.name}, ${m.name}'e yemek götür (${count} tane).`, 'food_' + m.name, 5 * 60000)
    return true
  }

  function supplyTool (m) {
    if (!auto) return false
    let donor = findDonor(m, 'kazma', 2)
    let what = 'kazma'
    let count = 1
    if (!donor && ALLOW_WOOD) { donor = findDonor(m, 'odun', 6); what = 'odun'; count = 4 }
    if (!donor || !canShare('tool_' + m.name)) return false
    order(m, { type: 'receive', ms: 30000 })
    order(donor, { type: 'share', to: m.name, what, count })
    decide(`${donor.name}, ${m.name}'e ${what === 'kazma' ? 'yedek kazmanı' : 'kazma yapması için odun'} götür.`, 'tool_' + m.name, 5 * 60000)
    return true
  }

  // ---------- Şefin düşünme döngüsü ----------
  function isNightNow () {
    const bot = getBot()
    if (!bot || !bot.time) return false
    const t = bot.time.timeOfDay
    return t >= 12542 && t <= 23459
  }

  // 1) Gece vardiyası ve uyku
  function nightTick (night) {
    const sleeping = humansSleeping.size > 0 && night
    // Biri yatağa girdiyse ekip de yatsın: yoksa uyanık botlar yüzünden gece atlanmaz
    if (sleeping) {
      let moved = 0
      for (const m of list()) {
        if (m.role === 'muhafiz' || m.role === 'takip') continue
        if (!(m.override && m.override.kind === 'uyku') && pushOverride(m, 'uyku', 'uyu', {})) moved++
      }
      if (moved) {
        decide(`${[...humansSleeping].join(', ')} yattı, ekip de yatıyor.`, 'sleep', 5 * 60000)
        announce('sleeptip', 'Yatak bulamayan bot olursa gece atlanmayabilir. "/gamerule playersSleepingPercentage 50" bunu çözer.', 60 * 60000)
      }
    } else {
      for (const m of list()) popOverride(m, 'uyku')
    }
    // Uyanma olayı kaçmış ya da oyuncu yatakta çıkmış olabilir: sabah listeyi temizle
    if (!night) humansSleeping.clear()

    if (!village) { nightShift = false; return }
    // Gece sürerken (alarm, dinlenme sonrası) boşta kalan işçiyi yeniden nöbete al
    if (night && nightShift && !sleeping) {
      let re = 0
      for (const m of list()) {
        if (!m.override && !m.pinned && WORK_ROLES.includes(m.role) && pushOverride(m, 'gece', 'bekci', {})) re++
      }
      if (re) assignGuards()
    }
    if (night && !nightShift && !sleeping) {
      nightShift = true
      const moved = []
      for (const m of list()) {
        if (!m.pinned && WORK_ROLES.includes(baseRole(m)) && pushOverride(m, 'gece', 'bekci', {})) moved.push(m.name)
      }
      assignGuards()
      if (moved.length) decide(`Gece oldu! ${moved.join(', ')} köy nöbetine. Herkes bölgesini tutsun.`, 'night', 0)
    } else if (!night && nightShift) {
      nightShift = false
      let back = 0
      for (const m of list()) if (popOverride(m, 'gece')) back++
      reorganize()
      if (back) decide('Sabah oldu, herkes işinin başına!', 'day', 0)
    }
  }

  // 2) Alarm: birden çok bot savaşıyorsa, çok mob varsa ya da baskın başladıysa herkesi sıcak noktaya topla
  function alarmTick (now) {
    // Madenciler mağarada sürekli mob görür, onları sayma. Aynı mobları birden çok bot görebileceği için
    // toplam değil, köy çevresindeki en kalabalık noktayı al.
    const nearVillage = (p) => !village || d2(p, village.center) <= village.radius + 16
    const recent = list().filter(m => m.lastFight && now - m.lastFight.at < 10000 && baseRole(m) !== 'madenci' && nearVillage(m.lastFight.pos))
    const hostiles = list().reduce((a, m) => (m.status && m.online && baseRole(m) !== 'madenci' && nearVillage(m.status.pos))
      ? Math.max(a, m.status.hostiles || 0) : a, 0)
    const raidMob = recent.some(m => RAID_MOBS.has(m.lastFight.mob))
    let reason = null
    if (raidActive) reason = 'köye baskın var'
    else if (raidMob) reason = 'yağmacılar geldi'
    else if (recent.length >= 3) reason = `${recent.length} kişi aynı anda savaşıyor`
    else if (hostiles >= 6) reason = `bir noktada ${hostiles} düşman mob var`

    if (reason) {
      let pos = village?.center
      if (recent.length) {
        const sx = recent.reduce((a, m) => a + m.lastFight.pos.x, 0) / recent.length
        const sy = recent.reduce((a, m) => a + m.lastFight.pos.y, 0) / recent.length
        const sz = recent.reduce((a, m) => a + m.lastFight.pos.z, 0) / recent.length
        pos = pos3({ x: sx, y: sy, z: sz })
      }
      if (!pos) return
      const moved = !alarm || d2(alarm.pos, pos) > 16
      if (!alarm) alarm = { since: now, pos, reason }
      alarm.lastTrigger = now
      if (moved) {
        alarm.pos = pos
        const called = []
        for (const m of list()) {
          if (m.role === 'muhafiz' || m.role === 'takip' || (m.pinned && m.role === 'dur')) continue
          if (pushOverride(m, 'alarm', 'bekci', { center: pos, radius: 14 })) called.push(m.name)
        }
        if (onAlarm) onAlarm(pos)
        decide(`ALARM: ${reason}! Herkes ${pos.x} ${pos.z} noktasına! (${called.length} bot)`, 'alarm', 20000)
      }
    } else if (alarm && now - alarm.lastTrigger >= T.alarmCalm) {
      for (const m of list()) popOverride(m, 'alarm')
      if (onAlarm) onAlarm(null)
      decide(`Alarm bitti (${Math.round((now - alarm.since) / 1000)} sn sürdü). Herkes yerine.`, 'alarmend', 0)
      alarm = null
      reorganize()
    }
  }

  // 3) Tekli zor kavgalara takviye
  function helpTick (now) {
    if (alarm) return
    for (const m of list()) {
      const f = m.lastFight
      if (!f || now - f.at > 8000 || !m.status) continue
      const hurt = m.status.hp < 12
      if (hurt || TOUGH_MOBS.has(f.mob)) {
        sendHelp(m, f.pos, hurt ? `canı ${m.status.hp}` : f.mob)
        m.lastFight = null
      }
    }
  }

  // 4) Yaralıyı dinlendir, bekçiyse bölgesine başka birini koy
  function restTick () {
    for (const m of list()) {
      const s = m.status
      if (!s || !m.online) continue
      const resting = m.override && m.override.kind === 'dinlen'
      // Yemeği olmayan bot can dolduramaz: dinlenen her bota yemek götürt
      if (resting && !(s.inv && s.inv.yemek)) supplyFood(m)
      if (!resting && s.hp <= T.restHp && !s.fighting && m.role !== 'muhafiz' && m.role !== 'takip') {
        m.restSince = Date.now()
        const sector = m.role === 'bekci' ? m.args : null
        if (!pushOverride(m, 'dinlen', 'dinlen', { center: safePlace() })) continue
        if (!(s.inv && s.inv.yemek)) supplyFood(m)
        let cover = null
        if (sector && sector.center) {
          cover = list().find(o => o !== m && o.online && !o.pinned && !o.override && WORK_ROLES.includes(o.role) &&
            o.status && o.status.hp > 14)
          if (cover && pushOverride(cover, 'nobet', 'bekci', sector)) cover.coveringFor = m.name
          else cover = null
        }
        decide(`${m.name} yaralı (can ${s.hp}), dinlenmeye çekiliyor.${cover ? ` Yerine ${cover.name} nöbette.` : ''}`, 'rest_' + m.name, 60000)
      } else if (resting && (s.hp >= T.backHp || Date.now() - (m.restSince || 0) > T.restMax)) {
        const healed = s.hp >= T.backHp
        popOverride(m, 'dinlen')
        for (const o of list()) {
          if (o.coveringFor === m.name) { o.coveringFor = null; popOverride(o, 'nobet') }
        }
        decide(healed ? `${m.name} toparlandı, işine dönüyor.` : `${m.name} uzun süredir dinleniyor ama canı dolmadı (yemeği yok olabilir), işine döndürdüm.`, 'back_' + m.name, 60000)
        assignGuards()
      }
    }
  }

  // 5) Aç olanı fark et (bot "aç" demeden önce durumundan)
  function supplyTick () {
    for (const m of list()) {
      const s = m.status
      if (!s || !m.online) continue
      if (s.food <= 10 && !(s.inv && s.inv.yemek)) supplyFood(m)
      if (baseRole(m) === 'madenci' && !(s.inv && s.inv.kazma) && m.needToolAt) supplyTool(m)
    }
  }

  // 6) İhtiyaca göre meslek dengesi
  function balanceTick (now) {
    if (now - lastBalance < T.balanceEvery) return
    lastBalance = now
    if (now - lastAutoChange < T.balanceGap || alarm || nightShift) return
    const all = list().filter(m => m.online)
    if (all.length < 2) return
    const count = (r) => list().filter(m => baseRole(m) === r).length
    const inv = {}
    for (const m of all) for (const [k, v] of Object.entries(m.status?.inv || {})) inv[k] = (inv[k] || 0) + v
    const free = (roles) => all.find(m => roles.includes(m.role) && !m.pinned && !m.override)

    if (village && count('bekci') === 0) {
      const m = free(['gezgin', 'oduncu', 'madenci'])
      if (m && autoSetRole(m, 'bekci', argsFor('bekci', {}), 'köy korumasız kaldı')) return reorganize()
    }
    // Yeni botların çantası doğal olarak boştur; "yemek az" demek için gerçekten acıkan biri olmalı
    const hungry = all.filter(m => m.status && m.status.food <= 12 && !(m.status.inv && m.status.inv.yemek)).length
    const gettingHungry = all.some(m => m.status && m.status.food <= 14)
    if (village && count('ciftci') === 0 && (hungry >= 2 || ((inv.yemek || 0) < all.length * 2 && gettingHungry))) {
      const m = free(['gezgin', 'oduncu', 'madenci'])
      if (m && autoSetRole(m, 'ciftci', argsFor('ciftci', {}), 'ekipte yemek azaldı')) return reorganize()
    }
    if (ALLOW_WOOD && (inv.odun || 0) < 6 && count('oduncu') === 0 && count('madenci') > 0) {
      const m = free(['gezgin']) || (count('bekci') > 2 ? free(['bekci']) : null)
      if (m && autoSetRole(m, 'oduncu', argsFor('oduncu', {}), 'odun bitti, madencilerin kazmaya ihtiyacı var')) return reorganize()
    }
    if ((inv.odun || 0) > 192 && count('oduncu') >= 2) {
      const m = free(['oduncu'])
      if (m && autoSetRole(m, 'madenci', argsFor('madenci', {}), 'odun yeter, madene geçsin')) return reorganize()
    }
  }

  // 7) Takılan botu kurtar
  function stuckTick (now) {
    for (const m of list()) {
      const s = m.status
      // Ekinleri bekleyen çiftçi bilerek durur, takılmış sayılmaz
      const idleFarmer = !!(s && s.job && s.job.kind === 'tarim')
      if (!s || !m.online || s.sleeping || idleFarmer || ['dur', 'dinlen', 'uyu', 'takip', 'muhafiz'].includes(m.role)) { m.stuck = null; continue }
      const progress = s.job ? s.job.done : -1
      if (!m.stuck || d2(m.stuck.pos, s.pos) > 1.5 || Math.abs(m.stuck.pos.y - s.pos.y) > 1.5 || m.stuck.progress !== progress) {
        // Gerçekten ilerlediyse uyarı sayısı sıfırlanır
        m.stuck = { pos: s.pos, since: now, progress, strikes: 0 }
        continue
      }
      if (now - m.stuck.since < T.stuckAfter) continue
      m.stuck.strikes++
      m.stuck.since = now
      if (m.stuck.strikes >= 3) {
        decide(`${m.name} sürekli takılıyor, yeniden başlatıyorum.`, 'restart_' + m.name, 0)
        m.stuck = null
        try { m.child && m.child.kill() } catch (e) {} // çıkışta otomatik yeniden açılır
      } else {
        const to = village?.center || safePlace()
        if (to) order(m, { type: 'goto', pos: to, radius: 6, ms: 30000 })
        decide(`${m.name} bir yerde takılmış gibi, köye çağırdım.`, 'stuck_' + m.name, 5 * 60000)
      }
    }
  }

  // 8) Sabah brifingi
  function teamTotals () {
    const t = {}
    for (const m of members.values()) for (const [k, v] of Object.entries(m.totals || {})) t[k] = (t[k] || 0) + v
    return t
  }
  function morningTick (night) {
    if (wasNight && !night && list().length) {
      const now = teamTotals()
      const delta = {}
      for (const [k, v] of Object.entries(now)) if (v - (morningSnapshot[k] || 0) > 0) delta[k] = v - (morningSnapshot[k] || 0)
      morningSnapshot = now
      const counts = {}
      for (const m of list()) counts[roleText(baseRole(m))] = (counts[roleText(baseRole(m))] || 0) + 1
      setTimeout(() => decide(`Günaydın ekip! Dün: ${fmt(delta)}. Bugünkü kadro: ${fmt(counts)}.`, 'brief', 10 * 60000), 6000)
    }
    wasNight = night
  }

  // Ekip botları dünyanın doğuş noktasında girer; köy çok uzaktaysa bunu bir kere duyur ve ışınlama öner
  // Kılıcı olmayan bekçileri toplu duyur (yardımcılar sohbete yazmadığı için şef söyler)
  function weaponTick () {
    const unarmed = list().filter(m => m.online && m.noWeapon).map(m => m.name)
    if (!unarmed.length) return
    announce('noweapon_' + unarmed.join(','),
      `Kılıcı olmayanlar: ${unarmed.join(', ')}. Birer kılıç (ya da balta) atarsanız alıp kuşanırlar.`, 10 * 60000)
  }

  function farTick () {
    if (!village) return
    const far = list().filter(m => m.online && m.status && !m.farNoted && d2(m.status.pos, village.center) > 150)
    if (!far.length) return
    const dist = Math.round(d2(far[0].status.pos, village.center))
    const leader = getBot()?.username || 'Claude'
    const tp = far.map(m => `/tp ${m.name} ${leader}`).join(' , ')
    if (announce('far', `${far.map(m => m.name).join(', ')} doğuş noktasında girdi, köy ~${dist} blok uzakta. Yürüyerek geliyorlar; hızlı gelsinler derseniz: ${tp}`.slice(0, 250), 0)) {
      far.forEach(m => { m.farNoted = true })
      decide(`${far.map(m => m.name).join(', ')} köye ~${dist} blok uzakta, yürüyerek geliyor.`)
    }
  }

  function tick () {
    if (!members.size) return
    const now = Date.now()
    const night = isNightNow()
    for (const m of members.values()) {
      if (m.online && m.status && now - m.status.at > T.staleStatus) m.online = false // eski bilgiyle karar verme
    }
    morningTick(night)
    farTick()
    weaponTick()
    if (!auto) return
    nightTick(night)
    alarmTick(now)
    helpTick(now)
    restTick()
    supplyTick()
    balanceTick(now)
    stuckTick(now)
  }
  const tickTimer = setInterval(() => { try { tick() } catch (e) { log('Şef hatası:', e.message) } }, 5000)

  // ---------- Kayıt ----------
  function snapshot () {
    return {
      village,
      depot,
      auto,
      members: list().map(m => ({ role: baseRole(m), args: m.override ? m.override.saved.args : m.args, pinned: m.pinned }))
    }
  }
  // force=false (otomatik kayıt): ekip boşsa son kadroyu silmesin, "geri yükle" ile aynı ekip gelsin
  function saveNow (force = true) {
    if (!force && !list().length) return
    try { fs.writeFileSync(SAVE_FILE, JSON.stringify(snapshot(), null, 2)) } catch (e) { log('Ekip kaydedilemedi:', e.message) }
  }
  function scheduleSave () {
    if (saveTimer) return
    saveTimer = setTimeout(() => { saveTimer = null; saveNow(false) }, 2000)
  }
  function restore (username) {
    let data
    try { data = JSON.parse(fs.readFileSync(SAVE_FILE, 'utf8')) } catch (e) { return say('Kayıtlı ekip yok.') }
    if (data.village) village = data.village
    if (data.depot) setDepot(data.depot)
    if (typeof data.auto === 'boolean') auto = data.auto
    const added = []
    for (const s of (data.members || []).slice(0, MAX - members.size)) {
      const args = (s.role === 'muhafiz' || s.role === 'takip') ? { ...s.args, owner: username } : s.args
      const m = spawn(s.role, args, { pinned: !!s.pinned })
      if (m) added.push(`${m.name} ${roleText(m.role)}`)
    }
    reorganize()
    say(added.length ? `Ekibi geri getirdim: ${added.join(', ')}` : 'Kayıtta kimse yok ya da ekip dolu.')
  }

  // ---------- Yardımcılar ----------
  function findTargets (word) {
    const all = list()
    if (!word || ['hepsi', 'herkes', 'tümü', 'tumu', 'hepiniz'].includes(word)) return all
    const byName = all.filter(m => m.name.toLowerCase() === word.toLowerCase())
    if (byName.length) return byName
    const num = parseInt(word)
    if (!isNaN(num) && String(num) === word) return all.filter(m => m.name === prefix + num)
    const role = ROLE_ALIASES[word]
    if (role) return all.filter(m => baseRole(m) === role)
    return []
  }

  function statusLine (m) {
    const s = m.status
    const tag = (m.pinned ? '🔒' : '') + (m.override ? `(${m.override.kind})` : '')
    if (!m.online || !s) return `${m.name}: ${roleText(m.role)}${tag} (bağlanıyor)`
    let extra = ''
    if (s.fighting) extra = ` savaşta:${s.fighting}`
    else if (s.sleeping) extra = ' uyuyor'
    else if (s.job) extra = ` ${s.job.kind} ${s.job.done}/${s.job.count || '∞'}`
    // Köyden uzaksa ne kadar uzakta olduğunu da söyle (yolda mı, yerinde mi anlaşılsın)
    if (village && s.pos) {
      const d = Math.round(d2(s.pos, village.center))
      if (d > village.radius + 16) extra += ` köye ${d} blok`
    }
    return `${m.name}: ${roleText(m.role)}${tag} can${s.hp} açlık${s.food}${extra}`
  }

  // ---------- Chat komutları: "bot ekip ..." ----------
  function command (username, args, player) {
    const sub = args[0] || 'yardım'
    const here = player ? pos3(player.position) : pos3(getBot()?.entity?.position)

    if (sub === 'yardım' || sub === 'yardim') {
      say('Ekip: kur [1-10] | ekle [sayı] [meslek] | çıkar [isim|meslek|hepsi] | dağıt | durum | rapor', true)
      say('Görev: ekip görev [isim|meslek|hepsi] [meslek] (bekçi, oduncu, madenci, çiftçi, muhafız, gezgin)', true)
      say('Köy: ekip köy burası [yarıçap] | ekip köy koru [yarıçap]. Depo: bot depo burası', true)
      say('Şef: ekip şef (son kararlar) | ekip otomatik aç/kapat | ekip kaydet | ekip geri yükle', true)
      say('Toplu: ekip gel | takip | dur | ver | işe dön', true)
      return
    }

    if (sub === 'kur') {
      const want = Math.min(MAX, Math.max(1, parseInt(args[1]) || 5))
      const n = Math.min(want, MAX - members.size)
      if (n <= 0) return say(`Ekip zaten dolu (${members.size}/${MAX}).`)
      if (!village && here) village = { center: here, radius: 24 }
      const added = []
      for (let i = 0; i < n; i++) {
        const role = plan[(members.size) % plan.length]
        const m = spawn(role, argsFor(role, { owner: username }))
        if (m) added.push(m)
      }
      reorganize()
      const summary = added.map(m => `${m.name} ${roleText(m.role)}`).join(', ')
      say(`Ekip kuruluyor (${added.length} bot, 5 sn arayla gelecekler): ${summary}`)
      if (village) say(`Köy merkezi: ${village.center.x} ${village.center.z}, ${village.radius} blok. Bekçiler bölgelere dağılacak.`)
      return
    }

    if (sub === 'ekle') {
      let count = 1
      let role = 'gezgin'
      for (const a of args.slice(1)) {
        if (!isNaN(parseInt(a))) count = parseInt(a)
        else if (ROLE_ALIASES[a]) role = ROLE_ALIASES[a]
      }
      if (role === 'oduncu' && !ALLOW_WOOD) return say('Odun kesmek kapalı, oduncu eklemiyorum. Açmak için config.json\'da "odunKes": true yapın.')
      count = Math.min(count, MAX - members.size)
      if (count <= 0) return say(`Ekip dolu (${members.size}/${MAX}). Önce birini çıkar.`)
      if (role === 'bekci' && !village && here) village = { center: here, radius: 24 }
      const added = []
      for (let i = 0; i < count; i++) {
        const m = spawn(role, argsFor(role, { owner: username, center: here }))
        if (m) added.push(m.name)
      }
      reorganize()
      say(`${added.join(', ')} ${roleText(role)} olarak geliyor. Ekip: ${members.size}/${MAX}`)
      return
    }

    if (sub === 'çıkar' || sub === 'cikar' || sub === 'kov' || sub === 'sil') {
      const targets = findTargets(args[1])
      if (!targets.length) return say('Kimi çıkarayım? İsim, meslek ya da "hepsi" yaz.')
      targets.forEach(dismiss)
      say(`${targets.map(m => m.name).join(', ')} ekipten çıktı.`)
      setTimeout(reorganize, 1000)
      return
    }

    if (sub === 'dağıt' || sub === 'dagit' || sub === 'bitir' || sub === 'kapat') {
      const n = list().length
      list().forEach(dismiss)
      nightShift = false
      if (alarm && onAlarm) onAlarm(null)
      alarm = null
      return say(n ? `Ekibi dağıttım (${n} bot). Teşekkürler çocuklar! ("bot ekip geri yükle" ile geri gelirler)` : 'Zaten ekip yok.')
    }

    if (sub === 'durum' || sub === 'liste') {
      if (!members.size) return say('Ekip yok. "bot ekip kur 5" ile kurabilirsin.')
      const lines = list().map(statusLine)
      for (let i = 0; i < lines.length; i += 2) say(lines.slice(i, i + 2).join(' | '), true)
      const flags = [nightShift && 'gece nöbeti', alarm && `ALARM (${alarm.reason})`, !auto && 'otomatik kapalı'].filter(Boolean)
      if (village) say(`Köy: ${village.center.x} ${village.center.z} (${village.radius} blok)${flags.length ? ', ' + flags.join(', ') : ''}`, true)
      return
    }

    if (sub === 'rapor' || sub === 'özet' || sub === 'ozet') {
      if (!members.size) return say('Ekip yok.')
      const inv = {}
      for (const m of list()) for (const [k, v] of Object.entries(m.status?.inv || {})) inv[k] = (inv[k] || 0) + v
      say(`Ekibin çantalarında: ${fmt(inv)}`, true)
      say(`Şimdiye kadar kırılan: ${fmt(teamTotals())}`, true)
      const counts = {}
      for (const m of list()) counts[roleText(baseRole(m))] = (counts[roleText(baseRole(m))] || 0) + 1
      say(`Kadro: ${fmt(counts)}${nightShift ? ' (gece nöbeti)' : ''}`, true)
      return
    }

    if (sub === 'şef' || sub === 'sef' || sub === 'kararlar') {
      const last = decisions.slice(-5)
      if (!last.length) return say(`Henüz bir karar vermedim. Otomatik yönetim ${auto ? 'açık' : 'kapalı'}.`)
      for (const d of last) {
        const ago = Math.round((Date.now() - d.at) / 60000)
        say(`${ago ? ago + ' dk önce' : 'az önce'}: ${d.text}`.slice(0, 250), true)
      }
      return
    }

    if (sub === 'otomatik') {
      const v = args[1]
      if (v === 'aç' || v === 'ac' || v === 'açık') auto = true
      else if (v === 'kapat' || v === 'kapalı' || v === 'kapali') {
        auto = false
        nightShift = false
        for (const m of list()) for (const k of Object.keys(OVERRIDE_PRI)) popOverride(m, k)
        if (alarm && onAlarm) onAlarm(null)
        alarm = null
      } else auto = !auto
      scheduleSave()
      return say(auto ? 'Otomatik yönetim açık: gece nöbeti, alarm, paylaşım ve meslek dengesine ben karar veririm.'
        : 'Otomatik yönetim kapalı: sadece sizin emirlerinizi uygularım.')
    }

    if (sub === 'kaydet') { saveNow(); return say(`Ekibi kaydettim (${list().length} bot).`) }
    if (sub === 'geri' || sub === 'yükle' || sub === 'yukle') return restore(username)

    if (sub === 'köy' || sub === 'koy' || sub === 'köyü' || sub === 'koyu') {
      const action = args[1]
      const r = Math.min(64, Math.max(10, parseInt(args[2]) || parseInt(args[1]) || village?.radius || 24))
      if (!here) return say('Neredesin göremiyorum.')
      village = { center: here, radius: r }
      if (action === 'koru' || action === 'savun') {
        const targets = list().filter(m => m.role !== 'muhafiz')
        // Meslek emrini assignGuards bölgesiyle birlikte tek seferde gönderir
        targets.forEach(m => { m.role = 'bekci'; m.override = null; m.pinned = false; m.coveringFor = null })
        const guards = assignGuards()
        if (!guards.length) return say('Köyü koruyacak kimse yok. Önce "bot ekip kur 5" de.')
        say(`Herkes köy nöbetine! Merkez ${here.x} ${here.z}, ${r} blok.`)
        say(guards.map(g => `${g.name}: ${direction(g.args.center)}`).join(', '))
      } else {
        reorganize()
        say(`Köy merkezi burası oldu (${here.x} ${here.z}, ${r} blok). Bekçiler yeni bölgelerine geçiyor.`)
      }
      scheduleSave()
      return
    }

    if (sub === 'görev' || sub === 'gorev' || sub === 'meslek' || sub === 'ata') {
      // ekip görev <kim> <meslek> [maden türü]
      const targets = findTargets(args[1])
      const role = ROLE_ALIASES[args[2]]
      if (!targets.length || !role) return say('Kullanım: bot ekip görev [isim|meslek|hepsi] [bekçi|oduncu|madenci|çiftçi|muhafız|gezgin]')
      if (role === 'oduncu' && !ALLOW_WOOD) return say('Odun kesmek kapalı, kimseyi oduncu yapmıyorum. Açmak için config.json\'da "odunKes": true yapın.')
      if (role === 'bekci' && !village && here) village = { center: here, radius: 24 }
      for (const m of targets) userSetRole(m, role, argsFor(role, { owner: username, center: here, ore: ORE_WORDS[args[3]] }))
      reorganize()
      say(`${targets.map(m => m.name).join(', ')} artık ${roleText(role)}. (Bu görevi ben değiştirmem; "ekip işe dön" kilidi açar.)`)
      return
    }

    if (sub === 'gel') {
      if (!here) return say('Seni göremiyorum.')
      for (const m of list()) order(m, { type: 'goto', pos: here, radius: 4, ms: 60000 })
      return say('Ekip, toplanın! Herkes yanına geliyor.')
    }
    if (sub === 'takip' || sub === 'dur') {
      for (const m of list()) userSetRole(m, sub, { owner: username })
      return say(sub === 'takip' ? `Ekip seni takip ediyor ${username}.` : 'Ekip durdu.')
    }
    if (sub === 'ver') {
      for (const m of list()) order(m, { type: 'give', to: username, all: false })
      return say(`Herkes topladıklarını sana getiriyor ${username}.`)
    }
    if (sub === 'işe' || sub === 'ise' || sub === 'devam') {
      list().forEach((m, i) => {
        const role = plan[i % plan.length]
        userSetRole(m, role, argsFor(role, { owner: username, center: here }), false)
      })
      reorganize()
      return say('Herkes varsayılan işine döndü, kilitler açıldı.')
    }

    say('Bu ekip komutunu bilmiyorum. "bot ekip yardım" yaz.')
  }

  // Tek bir yardımcıya doğrudan emir: "claude_3 gel" / "claude_3 bekçi" / "claude_3 git"
  function direct (username, name, args, player) {
    const m = findTargets(name)[0]
    if (!m) return say(`${name} diye biri yok ekipte.`)
    const word = args[0]
    const here = player ? pos3(player.position) : null
    if (ROLE_ALIASES[word]) return command(username, ['görev', name, ...args], player)
    if (word === 'gel') {
      if (!here) return say('Seni göremiyorum.')
      order(m, { type: 'goto', pos: here, radius: 3, ms: 60000 })
      return say(`${m.name}, ${username}'in yanına git!`)
    }
    if (word === 'takip' || word === 'dur') {
      userSetRole(m, word, { owner: username })
      return say(word === 'takip' ? `${m.name} seni takip ediyor.` : `${m.name} durdu.`)
    }
    if (word === 'ver') { order(m, { type: 'give', to: username, all: false }); return say(`${m.name} eşyalarını getiriyor.`) }
    if (word === 'git' || word === 'çık' || word === 'cik' || word === 'kov') return command(username, ['çıkar', name], player)
    if (!word || word === 'durum') return say(statusLine(m), true)
    say(`${m.name}'e şunları diyebilirsin: gel, takip, dur, ver, durum, git, ya da bir meslek.`)
  }

  function setHome (home) {
    if (!village && home) { village = { center: pos3(home), radius: 24 }; reorganize() }
  }

  function setDepot (pos) {
    depot = pos3(pos)
    for (const m of list()) order(m, { type: 'depot', pos: depot })
    scheduleSave()
  }

  function onHumanSleep (name, sleeping) {
    if (sleeping) humansSleeping.add(name)
    else humansSleeping.delete(name)
  }
  const onPlayerLeft = (name) => humansSleeping.delete(name)

  function onRaid (active) {
    if (active && !raidActive) decide('Köye baskın başladı!', 'raid', 60000)
    raidActive = active
  }

  // Başlangıçta kayıtlı depo varsa al (bot.js'teki "bot depo burası" ile de güncellenir)
  if (getDepot && getDepot()) depot = pos3(getDepot())

  return {
    command,
    direct,
    setHome,
    setDepot,
    onHumanSleep,
    onPlayerLeft,
    onRaid,
    members,
    killAll,
    getVillage: () => village,
    // testler için
    _onMessage: (name, msg) => { const m = members.get(name); if (m) onMessage(m, msg) },
    _tick: tick,
    _decisions: decisions,
    _state: () => ({ alarm, nightShift, auto, depot }),
    _T: T,
    _stop: () => clearInterval(tickTimer)
  }
}

module.exports = { createEkip, ROLE_ALIASES, PLAN, MAX }
