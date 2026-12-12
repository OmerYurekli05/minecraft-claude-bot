// Ekip yöneticisi: şef bot (Claude) 1-10 yardımcı botu ayrı süreçler olarak başlatır,
// onlara meslek verir ve orkestra şefi gibi yönetir:
//  - köyü bölgelere ayırıp bekçilere paylaştırır
//  - gece olunca işçileri nöbete çağırır, sabah işlerine geri yollar
//  - zor durumda kalan arkadaşına en yakın bekçiyi yardıma yollar
//  - ölen/çöken botu yeniden başlatır, eksiklerini (kazma, yemek) chat'te duyurur
const { fork } = require('child_process')
const path = require('path')

const MAX = 10
const ROLE_TEXT = {
  bekci: 'bekçi', oduncu: 'oduncu', madenci: 'madenci', ciftci: 'çiftçi',
  muhafiz: 'muhafız', gezgin: 'gezgin', takip: 'takipçi', dur: 'bekliyor'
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
const ORE_WORDS = { kömür: 'komur', komur: 'komur', demir: 'demir', bakır: 'bakir', bakir: 'bakir', altın: 'altin', altin: 'altin', elmas: 'elmas', redstone: 'redstone', lapis: 'lapis', zümrüt: 'zumrut', zumrut: 'zumrut' }

function createEkip ({ say, log, config, prefix, getBot, getHome }) {
  const members = new Map() // name -> member
  let village = null // { center: {x,y,z}, radius }
  let nightShift = false
  let launchChain = Promise.resolve()
  let lastAnnounce = 0
  const announced = {}

  const pos3 = (p) => p && { x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z) }
  const d2 = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
  const roleText = (r) => ROLE_TEXT[r] || r || '?'

  // Şefin chat'i doldurmaması için duyurular seyreltilir
  function announce (key, text, perKeyMs = 60000) {
    const now = Date.now()
    if (announced[key] && now - announced[key] < perKeyMs) return
    if (now - lastAnnounce < 5000) return
    announced[key] = now
    lastAnnounce = now
    say(text)
  }

  // ---------- Süreç yönetimi ----------
  function freeName () {
    for (let i = 1; i <= MAX; i++) {
      const n = prefix + i
      if (!members.has(n)) return n
    }
    return null
  }

  function spawn (role, args = {}) {
    if (members.size >= MAX) return null
    const name = freeName()
    if (!name) return null
    const m = { name, role, args, dayRole: null, status: null, child: null, dismissed: false, restarts: 0, helpUntil: 0, online: false }
    members.set(name, m)
    queueLaunch(m)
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
      }
    })
  }

  function order (m, msg) {
    if (m.child && m.child.connected) {
      try { m.child.send(msg) } catch (e) {}
    }
  }

  function setRole (m, role, args = {}) {
    m.role = role
    m.args = args
    order(m, { type: 'role', role, args })
  }

  function dismiss (m) {
    m.dismissed = true
    if (!m.child) { members.delete(m.name); return }
    order(m, { type: 'quit' })
    const c = m.child
    setTimeout(() => { try { c.kill() } catch (e) {} }, 4000)
  }

  function killAll () {
    for (const m of members.values()) {
      m.dismissed = true
      try { m.child && m.child.kill() } catch (e) {}
    }
  }
  process.on('exit', killAll)
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.on(sig, () => { killAll(); process.exit(0) })
  }

  // ---------- Meslek argümanları ----------
  function argsFor (role, ctx) {
    const center = ctx.center || village?.center
    switch (role) {
      case 'ciftci': return { center, radius: ctx.radius || 10 }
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
    const guards = [...members.values()].filter(m => m.role === 'bekci' && !m.dismissed)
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

  function direction (center) {
    if (!village) return ''
    const dx = center.x - village.center.x
    const dz = center.z - village.center.z
    if (Math.abs(dx) < 3 && Math.abs(dz) < 3) return 'merkez'
    const ang = Math.atan2(dz, dx) * 180 / Math.PI // +x doğu, +z güney
    const names = ['doğu', 'güneydoğu', 'güney', 'güneybatı', 'batı', 'kuzeybatı', 'kuzey', 'kuzeydoğu']
    return names[Math.round(((ang + 360) % 360) / 45) % 8]
  }

  // ---------- İşçilerden gelen mesajlar ----------
  function onMessage (m, msg) {
    switch (msg.type) {
      case 'hello': break
      case 'spawn':
        m.online = true
        log(`${m.name} sunucuya girdi (${m.role}).`)
        order(m, { type: 'role', role: m.role, args: m.args })
        break
      case 'status': m.status = msg; m.online = true; break
      case 'fight': m.lastFight = { pos: msg.pos, mob: msg.mob, at: Date.now() }; break
      case 'lowhp':
        announce('low_' + m.name, `${m.name} yaralı, geri çekiliyor!`, 60000)
        sendHelp(m, msg.pos, 'yaralı')
        break
      case 'dead':
        announce('dead_' + m.name, `${m.name} öldü. Eşyalarını alıp işine dönecek.`, 60000)
        break
      case 'needtool':
        announce('tool_' + m.name, `${m.name} kazma istiyor (${msg.block}). Biri kazma atabilir mi?`, 10 * 60000)
        break
      case 'full':
        announce('full_' + m.name, `${m.name}'in çantası doldu. Yakına sandık koyun ya da "bot ekip ver" deyin.`, 10 * 60000)
        break
      case 'hungry':
        announce('hungry_' + m.name, `${m.name} çok aç, ona biraz yemek atın.`, 10 * 60000)
        break
      case 'jobdone':
        m.totals = m.totals || {}
        m.totals[msg.kind] = (m.totals[msg.kind] || 0) + (msg.done || 0)
        log(`${m.name} işini bitirdi: ${msg.kind} ${msg.done}/${msg.count}`)
        break
      case 'say': log(`${m.name} diyor ki:`, msg.text); break
      case 'pong': m.online = true; break
    }
  }

  // Zor durumdaki arkadaşa en yakın boştaki bekçiyi (yoksa herhangi birini) yolla
  function sendHelp (victim, pos, reason) {
    if (!pos) return
    const now = Date.now()
    const candidates = [...members.values()]
      .filter(o => o !== victim && o.online && o.status && !o.status.fighting && o.helpUntil < now &&
        o.role !== 'muhafiz' && o.status.hp > 10 && d2(o.status.pos, pos) < 96)
      .sort((a, b) => (a.role === 'bekci' ? 0 : 1) - (b.role === 'bekci' ? 0 : 1) || d2(a.status.pos, pos) - d2(b.status.pos, pos))
    const helper = candidates[0]
    if (!helper) return
    helper.helpUntil = now + 45000
    order(helper, { type: 'goto', pos, radius: 8, ms: 40000 })
    announce('help_' + victim.name, `${helper.name}, ${victim.name}'e yardıma git! (${reason})`, 30000)
  }

  // ---------- Şefin düşünme döngüsü ----------
  function isNightNow () {
    const bot = getBot()
    if (!bot || !bot.time) return false
    const t = bot.time.timeOfDay
    return t >= 12542 && t <= 23459
  }

  function tick () {
    if (!members.size) return
    const now = Date.now()

    // 1) Gece vardiyası: köy varsa işçiler nöbete, sabah işlerine
    if (village) {
      const night = isNightNow()
      if (night && !nightShift) {
        nightShift = true
        const moved = []
        for (const m of members.values()) {
          if (['oduncu', 'madenci', 'ciftci', 'gezgin'].includes(m.role)) {
            m.dayRole = { role: m.role, args: m.args }
            m.role = 'bekci'
            moved.push(m.name)
          }
        }
        assignGuards()
        if (moved.length) announce('night', `Gece oldu! ${moved.join(', ')} köy nöbetine. Herkes bölgesini tutsun.`, 0)
      } else if (!night && nightShift) {
        nightShift = false
        const back = []
        for (const m of members.values()) {
          if (m.dayRole) {
            setRole(m, m.dayRole.role, m.dayRole.args)
            m.dayRole = null
            back.push(m.name)
          }
        }
        assignGuards()
        if (back.length) announce('day', 'Sabah oldu, herkes işinin başına!', 0)
      }
    }

    // 2) Zorlu kavgalarda takviye yolla
    for (const m of members.values()) {
      const f = m.lastFight
      if (!f || now - f.at > 8000 || !m.status) continue
      const hurt = m.status.hp < 12
      if (hurt || TOUGH_MOBS.has(f.mob)) {
        sendHelp(m, f.pos, hurt ? `canı ${m.status.hp}` : f.mob)
        m.lastFight = null
      }
    }

    // 3) Kimse online değilse ve sunucu kapalıysa sessiz kal
  }
  setInterval(() => { try { tick() } catch (e) { log('Şef hatası:', e.message) } }, 5000)

  // ---------- Yardımcılar ----------
  function findTargets (word) {
    const all = [...members.values()]
    if (!word || ['hepsi', 'herkes', 'tümü', 'tumu', 'hepiniz'].includes(word)) return all
    const byName = all.filter(m => m.name.toLowerCase() === word.toLowerCase())
    if (byName.length) return byName
    const num = parseInt(word)
    if (!isNaN(num) && String(num) === word) return all.filter(m => m.name === prefix + num)
    const role = ROLE_ALIASES[word]
    if (role) return all.filter(m => m.role === role)
    return []
  }

  function statusLine (m) {
    const s = m.status
    if (!m.online || !s) return `${m.name}: ${roleText(m.role)} (bağlanıyor)`
    let extra = ''
    if (s.fighting) extra = ` savaşta:${s.fighting}`
    else if (s.sleeping) extra = ' uyuyor'
    else if (s.job) extra = ` ${s.job.kind} ${s.job.done}/${s.job.count || '∞'}`
    return `${m.name}: ${roleText(m.role)} can${s.hp} açlık${s.food}${extra}`
  }

  // ---------- Chat komutları: "bot ekip ..." ----------
  function command (username, args, player) {
    const sub = args[0] || 'yardım'
    const here = player ? pos3(player.position) : pos3(getBot()?.entity?.position)

    if (sub === 'yardım' || sub === 'yardim') {
      say('Ekip: kur [1-10] | ekle [sayı] [meslek] | çıkar [isim|meslek|hepsi] | dağıt | durum | rapor', true)
      say('Görev: ekip görev [isim|meslek|hepsi] [meslek] (bekçi, oduncu, madenci, çiftçi, muhafız, gezgin)', true)
      say('Köy: ekip köy burası [yarıçap] | ekip köy koru [yarıçap] (herkes nöbete)', true)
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
        const role = PLAN[(members.size) % PLAN.length]
        const m = spawn(role, argsFor(role, { owner: username }))
        if (m) added.push(m)
      }
      assignGuards()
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
      count = Math.min(count, MAX - members.size)
      if (count <= 0) return say(`Ekip dolu (${members.size}/${MAX}). Önce birini çıkar.`)
      if (role === 'bekci' && !village && here) village = { center: here, radius: 24 }
      const added = []
      for (let i = 0; i < count; i++) {
        const m = spawn(role, argsFor(role, { owner: username, center: here }))
        if (m) added.push(m.name)
      }
      if (role === 'bekci') assignGuards()
      say(`${added.join(', ')} ${roleText(role)} olarak geliyor. Ekip: ${members.size}/${MAX}`)
      return
    }

    if (sub === 'çıkar' || sub === 'cikar' || sub === 'kov' || sub === 'sil') {
      const targets = findTargets(args[1])
      if (!targets.length) return say('Kimi çıkarayım? İsim, meslek ya da "hepsi" yaz.')
      targets.forEach(dismiss)
      say(`${targets.map(m => m.name).join(', ')} ekipten çıktı.`)
      setTimeout(assignGuards, 1000)
      return
    }

    if (sub === 'dağıt' || sub === 'dagit' || sub === 'bitir' || sub === 'kapat') {
      const n = members.size
      ;[...members.values()].forEach(dismiss)
      nightShift = false
      return say(n ? `Ekibi dağıttım (${n} bot). Teşekkürler çocuklar!` : 'Zaten ekip yok.')
    }

    if (sub === 'durum' || sub === 'liste') {
      if (!members.size) return say('Ekip yok. "bot ekip kur 5" ile kurabilirsin.')
      const lines = [...members.values()].map(statusLine)
      for (let i = 0; i < lines.length; i += 2) say(lines.slice(i, i + 2).join(' | '), true)
      if (village) say(`Köy: ${village.center.x} ${village.center.z} (${village.radius} blok)${nightShift ? ', gece nöbeti var' : ''}`, true)
      return
    }

    if (sub === 'rapor' || sub === 'özet' || sub === 'ozet') {
      if (!members.size) return say('Ekip yok.')
      const inv = {}
      const totals = {}
      for (const m of members.values()) {
        for (const [k, v] of Object.entries(m.status?.inv || {})) inv[k] = (inv[k] || 0) + v
        for (const [k, v] of Object.entries(m.totals || {})) totals[k] = (totals[k] || 0) + v
      }
      const fmt = (o) => Object.entries(o).map(([k, v]) => `${v} ${k}`).join(', ') || 'henüz bir şey yok'
      say(`Ekibin çantalarında: ${fmt(inv)}`, true)
      say(`Şimdiye kadar kırılan: ${fmt(totals)}`, true)
      const counts = {}
      for (const m of members.values()) counts[roleText(m.role)] = (counts[roleText(m.role)] || 0) + 1
      say(`Kadro: ${fmt(counts)}${nightShift ? ' (gece nöbeti)' : ''}`, true)
      return
    }

    if (sub === 'köy' || sub === 'koy' || sub === 'köyü' || sub === 'koyu') {
      const action = args[1]
      const r = Math.min(64, Math.max(10, parseInt(args[2]) || parseInt(args[1]) || village?.radius || 24))
      if (!here) return say('Neredesin göremiyorum.')
      village = { center: here, radius: r }
      if (action === 'koru' || action === 'savun') {
        const list = [...members.values()].filter(m => m.role !== 'muhafiz')
        list.forEach(m => { m.role = 'bekci'; m.dayRole = null })
        const guards = assignGuards()
        if (!guards.length) return say('Köyü koruyacak kimse yok. Önce "bot ekip kur 5" de.')
        say(`Herkes köy nöbetine! Merkez ${here.x} ${here.z}, ${r} blok.`)
        say(guards.map(g => `${g.name}: ${direction(g.args.center)}`).join(', '))
      } else {
        assignGuards()
        say(`Köy merkezi burası oldu (${here.x} ${here.z}, ${r} blok). Bekçiler yeni bölgelerine geçiyor.`)
      }
      return
    }

    if (sub === 'görev' || sub === 'gorev' || sub === 'meslek' || sub === 'ata') {
      // ekip görev <kim> <meslek> [maden türü]
      const targets = findTargets(args[1])
      const role = ROLE_ALIASES[args[2]]
      if (!targets.length || !role) return say('Kullanım: bot ekip görev [isim|meslek|hepsi] [bekçi|oduncu|madenci|çiftçi|muhafız|gezgin]')
      if (role === 'bekci' && !village && here) village = { center: here, radius: 24 }
      for (const m of targets) {
        m.dayRole = null
        setRole(m, role, argsFor(role, { owner: username, center: here, ore: ORE_WORDS[args[3]] }))
      }
      assignGuards()
      say(`${targets.map(m => m.name).join(', ')} artık ${roleText(role)}.`)
      return
    }

    if (sub === 'gel') {
      if (!here) return say('Seni göremiyorum.')
      for (const m of members.values()) order(m, { type: 'goto', pos: here, radius: 4, ms: 60000 })
      return say('Ekip, toplanın! Herkes yanına geliyor.')
    }
    if (sub === 'takip' || sub === 'dur') {
      for (const m of members.values()) setRole(m, sub, { owner: username })
      return say(sub === 'takip' ? `Ekip seni takip ediyor ${username}.` : 'Ekip durdu.')
    }
    if (sub === 'ver') {
      for (const m of members.values()) order(m, { type: 'give', to: username, all: false })
      return say(`Herkes topladıklarını sana getiriyor ${username}.`)
    }
    if (sub === 'işe' || sub === 'ise' || sub === 'devam') {
      ;[...members.values()].forEach((m, i) => {
        const role = PLAN[i % PLAN.length]
        setRole(m, role, argsFor(role, { owner: username, center: here }))
      })
      assignGuards()
      return say('Herkes varsayılan işine döndü.')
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
      setRole(m, word, { owner: username })
      return say(word === 'takip' ? `${m.name} seni takip ediyor.` : `${m.name} durdu.`)
    }
    if (word === 'ver') { order(m, { type: 'give', to: username, all: false }); return say(`${m.name} eşyalarını getiriyor.`) }
    if (word === 'git' || word === 'çık' || word === 'cik' || word === 'kov') return command(username, ['çıkar', name], player)
    if (!word || word === 'durum') return say(statusLine(m), true)
    say(`${m.name}'e şunları diyebilirsin: gel, takip, dur, ver, durum, git, ya da bir meslek.`)
  }

  function setHome (home) {
    if (!village && home) village = { center: pos3(home), radius: 24 }
  }

  return { command, direct, setHome, members, getVillage: () => village, killAll }
}

module.exports = { createEkip, ROLE_ALIASES, PLAN, MAX }
