// Claude - arkadaş sunucusunda insan gibi yaşayan bot.
// Aynı dosya iki şekilde çalışır:
//  - Şef (normal `npm start`): chat'i dinler, kendi hayatını yaşar, ekip botlarını yönetir.
//  - İşçi (ekip.js tarafından fork edilir, EKIP_NAME ortam değişkeniyle): sessizdir,
//    sadece şeften gelen görevleri yapar ve durumunu şefe bildirir.
const mineflayer = require('mineflayer')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')
const { Vec3 } = require('vec3')
const fs = require('fs')
const path = require('path')

// Sunucu adresi repoda tutulmaz: ilk çalıştırmada config.example.json'dan config.json oluşturulur,
// kullanıcı kendi sunucu IP'sini oraya yazar (config.json .gitignore'da).
const CONFIG_PATH = path.join(__dirname, 'config.json')
if (!fs.existsSync(CONFIG_PATH)) {
  fs.copyFileSync(path.join(__dirname, 'config.example.json'), CONFIG_PATH)
  console.log(`config.json oluşturuldu: ${CONFIG_PATH}`)
  console.log('İçindeki "host" alanına sunucunun IP adresini yazıp tekrar "npm start" de.')
  if (!process.env.MC_HOST) process.exit(1)
}
const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
// Test ya da başka sunucu için config'i ezmeden: MC_HOST=localhost MC_PORT=25565 npm start
if (process.env.MC_HOST) config.host = process.env.MC_HOST
if (process.env.MC_PORT) config.port = parseInt(process.env.MC_PORT)
if (!config.host || config.host === 'SUNUCU_IP') {
  console.log(`Sunucu adresi girilmemiş. ${CONFIG_PATH} dosyasındaki "host" alanına sunucunun IP adresini yaz.`)
  process.exit(1)
}
// Güvenlik ayarları: varsayılan KAPALI. config.json'da true yapılmadıkça botlar ağaç kesmez, sandık açmaz.
const ALLOW_WOOD = config.odunKes === true
const ALLOW_CHEST = config.sandikKullan === true

const { GoalNear, GoalNearXZ, GoalFollow, GoalBlock, GoalInvert, GoalLookAtBlock } = goals

const WORKER = !!(process.env.EKIP_NAME && process.send)
const USERNAME = WORKER ? process.env.EKIP_NAME : config.username
const WORKER_PREFIX = config.username.slice(0, 12) + '_'

// ---------- Sabitler ----------
const HOSTILE = new Set([
  'zombie', 'husk', 'drowned', 'zombie_villager', 'skeleton', 'stray', 'bogged', 'wither_skeleton',
  'spider', 'cave_spider', 'creeper', 'witch', 'slime', 'magma_cube', 'phantom', 'pillager',
  'vindicator', 'evoker', 'ravager', 'vex', 'silverfish', 'endermite', 'blaze', 'ghast',
  'guardian', 'elder_guardian', 'hoglin', 'zoglin', 'piglin_brute', 'breeze', 'shulker'
])
// Sadece bize vurursa karşılık verilecek nötr moblar.
// Demir golem ve kurt (oyuncuların köpekleri) bilerek yok: köyde golemle kavga etmesin.
const NEUTRAL = new Set(['enderman', 'zombified_piglin', 'piglin', 'bee', 'llama', 'polar_bear'])

const WEAPONS = [
  'netherite_sword', 'diamond_sword', 'iron_sword', 'stone_sword', 'golden_sword', 'wooden_sword',
  'netherite_axe', 'diamond_axe', 'iron_axe', 'stone_axe', 'golden_axe', 'wooden_axe'
]
const BAD_FOOD = new Set(['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'chicken', 'suspicious_stew', 'chorus_fruit'])

const ARMOR_TIERS = ['leather', 'golden', 'chainmail', 'iron', 'diamond', 'netherite']
const ARMOR_SLOTS = [
  { suffix: '_helmet', dest: 'head', slot: 5 },
  { suffix: '_chestplate', dest: 'torso', slot: 6 },
  { suffix: '_leggings', dest: 'legs', slot: 7 },
  { suffix: '_boots', dest: 'feet', slot: 8 }
]

// Maden kazarken yolda kırmasın diye korunan yapı blokları
const PROTECTED_PATTERNS = [
  '_planks', 'glass', 'brick', 'wool', 'carpet', 'door', 'chest', 'barrel', '_bed', 'furnace',
  'crafting_table', 'bookshelf', 'concrete', 'terracotta', 'fence', 'wall', 'stairs', 'slab',
  'lantern', 'torch', 'sign', 'shulker_box', 'quartz', 'polished_', 'smooth_', 'chiseled_', 'hopper',
  'anvil', 'beacon', 'enchanting_table', 'jukebox', 'note_block', 'rail', 'ladder', 'trapdoor', 'stripped_',
  'bell', 'composter', 'lectern', 'smoker', 'blast_furnace', 'cartography_table', 'fletching_table',
  'grindstone', 'loom', 'smithing_table', 'stonecutter', 'cauldron', 'farmland', 'hay_block', 'path',
  // Ev duvarlarında sık kullanılan ham malzemeler: yol açarken bunları da delmesin
  '_log', '_wood', '_stem', '_hyphae', 'cobblestone', 'mossy_', 'cut_', 'tiles', 'packed_mud', 'mud_brick',
  'iron_block', 'gold_block', 'diamond_block', 'emerald_block', 'lapis_block', 'copper_block', 'coal_block',
  'redstone_block', 'bamboo_block', 'bamboo_mosaic', 'sandstone', 'purpur', 'prismarine', 'end_stone_brick',
  'banner', 'flower_pot', 'item_frame', 'painting', 'campfire', 'candle', 'scaffolding', 'chain', 'bars', 'pane'
]
// Ağaç kütüğünün altında olabilecek doğal zeminler
const TREE_GROUND = new Set(['dirt', 'grass_block', 'podzol', 'coarse_dirt', 'rooted_dirt', 'moss_block', 'mycelium',
  'mud', 'muddy_mangrove_roots', 'mangrove_roots', 'snow_block', 'farmland', 'dirt_path'])

const ORES = {
  komur: ['coal_ore', 'deepslate_coal_ore'],
  demir: ['iron_ore', 'deepslate_iron_ore'],
  bakir: ['copper_ore', 'deepslate_copper_ore'],
  altin: ['gold_ore', 'deepslate_gold_ore', 'nether_gold_ore'],
  elmas: ['diamond_ore', 'deepslate_diamond_ore'],
  redstone: ['redstone_ore', 'deepslate_redstone_ore'],
  lapis: ['lapis_ore', 'deepslate_lapis_ore'],
  zumrut: ['emerald_ore', 'deepslate_emerald_ore']
}
const ORE_ALIASES = {
  kömür: 'komur', komur: 'komur', coal: 'komur',
  demir: 'demir', iron: 'demir',
  bakır: 'bakir', bakir: 'bakir', copper: 'bakir',
  altın: 'altin', altin: 'altin', gold: 'altin',
  elmas: 'elmas', diamond: 'elmas',
  redstone: 'redstone', kızıltaş: 'redstone', kiziltas: 'redstone',
  lapis: 'lapis',
  zümrüt: 'zumrut', zumrut: 'zumrut', emerald: 'zumrut'
}

// Ekin -> { olgunluk yaşı, ekmek için gereken tohum }
const CROPS = {
  wheat: { maxAge: 7, seed: 'wheat_seeds' },
  carrots: { maxAge: 7, seed: 'carrot' },
  potatoes: { maxAge: 7, seed: 'potato' },
  beetroots: { maxAge: 3, seed: 'beetroot_seeds' }
}

const JOKES = [
  "Creeper'a sarılmak istedim, beni patlayarak reddetti.",
  "Enderman'a baktım, o da bana baktı. İkimiz de pişman olduk.",
  'Elmas bulmak kolay, önündeki lavı görmek zor.',
  'Zombiler neden yavaş yürür? Acele etmiyorlar, beyin zaten kaçmıyor.',
  "Yatağımı Nether'e koydum. Artık yatağım yok, krater manzaralı bir evim var.",
  'Benim kazmam taştan ama umutlarım elmastan.',
  "Köylüye 'hmm' dedim, o da 'hmm' dedi. Hayatımın en derin sohbetiydi.",
  'Gece dışarıda kalmak cesaret değil, ölüm ekranını özlemektir.',
  'Kum düşer, çakıl düşer, benim de moralim düşer.',
  'İskeletler neden hiç kavga etmez? Çünkü hiçbirinin yüreği yok.',
  'Tavuğa yumurta attım, bir tavuk daha çıktı. Bu bir çiftlik değil, bir döngü.'
]
const ROASTS = [
  '{n} yine mi öldün? Ben botum ve senden iyi hayatta kalıyorum.',
  'Saygı duruşu: {n}. Eşyaları da büyük ihtimalle lavda.',
  '{n}, ölüm ekranını o kadar seviyorsun ki oraya ev yapacaksın galiba.',
  'Üzülme {n}, en azından respawn tuşu çalışıyor.',
  '{n} için bir dakikalık sessizlik... tamam yeter.',
  '{n} öldü. Ama geçen seferki daha yaratıcıydı.'
]
const GREETINGS = ['Selam {n}!', 'Hoş geldin {n}!', 'Ooo {n} gelmiş, selam!', 'Hey {n}, naber?', '{n}! Seni bekliyordum.']
const HOW_ARE_YOU = ['İyiyim, sen nasılsın?', 'Fena değil, {a}.', 'Bomba gibiyim! Şu an {a}.', 'İdare eder, {a}.']
const THANKS = ['Rica ederim!', 'Ne demek, her zaman.', 'Lafı mı olur!', 'Sen yeter ki iste.']
const IDLE_LINES = [
  'Bugün hava güzel, biraz odun keseyim bari.',
  'Şu dağın arkasında ne var acaba?',
  'Bir gün kendi evimi yapacağım. Camlı, şömineli.',
  'Ekip olarak fena değiliz bence.',
  'Kimse benimle konuşmuyor, ben de taşlarla konuşuyorum.'
]
const DEATH_WORDS = [
  'was slain', 'was shot', 'drowned', 'blew up', 'was blown up', 'fell', 'hit the ground', 'burned',
  'went up in flames', 'tried to swim in lava', 'died', 'starved', 'suffocated', 'was killed',
  'was pricked', 'experienced kinetic', 'froze', 'was squished', 'withered', 'was impaled',
  'was fireballed', 'discovered the floor was lava', 'walked into', 'was struck by lightning',
  'was squashed', 'was stung', 'was obliterated', 'went off with a bang', 'was poked', 'didn\'t want to live'
]

const MODE_TEXT = {
  yasa: 'kendi kendime takılıyorum',
  gez: 'etrafı geziyorum',
  takip: 'birini takip ediyorum',
  koru: 'birini koruyorum',
  devriye: 'devriye geziyorum',
  dur: 'öylece duruyorum',
  is: 'çalışıyorum'
}

// ---------- Durum ----------
let bot
let intervals = []
let quitting = false
let ekip = null // şef tarafında ekip yöneticisi
// Bağlantı takibi: sürekli kısa sürede kopuyorsa (ağır/lag'lı sunucu) yeniden bağlanmayı seyrelt,
// her girişte selam verip sohbeti doldurma
const conn = { lastSpawn: 0, lastEnd: 0, greeted: false, quickDrops: 0 }
const S = {}
function resetState () {
  Object.assign(S, {
    mode: WORKER ? 'gez' : 'yasa', // yasa | gez | takip | koru | devriye | dur | is
    baseMode: WORKER ? 'gez' : 'yasa', // iş bitince dönülecek mod
    owner: null,
    patrol: null, // { center, radius }
    target: null,
    lastAttack: 0,
    fleeing: false,
    retreating: false,
    eating: false,
    busy: false, // uyurken / yatağa giderken / eşya verirken
    itemTarget: null,
    moveStarted: 0,
    nextWander: 0,
    nextIdle: 0,
    nextSleepTry: 0,
    nextActivity: Date.now() + 20000,
    job: null,
    deathPos: null,
    role: S.role || null, // işçi mesleği (respawn sonrası korunur)
    roleArgs: S.roleArgs || {},
    roleTimer: null,
    spawnedAt: Date.now()
  })
}
resetState()
if (!S.home && config.home) S.home = new Vec3(config.home.x, config.home.y, config.home.z)
if (!S.depot && config.depot) S.depot = new Vec3(config.depot.x, config.depot.y, config.depot.z)

const lastSaid = {}
const wait = (ms) => new Promise(r => setTimeout(r, ms))
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
const rand = (a, b) => a + Math.random() * (b - a)
function log (...a) { console.log(new Date().toLocaleTimeString(), WORKER ? `[${USERNAME}]` : '', ...a) }
const dist = (e) => e.position.distanceTo(bot.entity.position)
const v3 = (p) => p && new Vec3(p.x, p.y, p.z)

// İnsan gibi yazma: mesajlar sıraya girer, uzunluğuna göre biraz "yazma" süresi beklenir.
// İşçiler herkese açık chat'e yazmaz; sözlerini şefe iletir (spam olmasın diye).
let chatQueue = Promise.resolve()
function say (text, fast = false) {
  if (WORKER) { report('say', { text }); return }
  chatQueue = chatQueue.then(async () => {
    const typing = fast ? 150 : Math.min(3500, 350 + text.length * 30 * rand(0.7, 1.3))
    await wait(typing)
    if (bot && bot.entity) bot.chat(text)
  }).catch(() => {})
}
function sayOnce (key, text, ms) {
  const now = Date.now()
  if (lastSaid[key] && now - lastSaid[key] < ms) return
  lastSaid[key] = now
  say(text)
}

// İşçi -> şef bildirimleri
function report (type, data = {}) {
  if (!WORKER) return
  try { process.send({ type, name: USERNAME, ...data }) } catch (e) {}
}

let safeMoves, digMoves

// ---------- Performans ----------
// Her bot dünyayı ayrı yükler; varsayılan 12 chunk (625 chunk) köyde duran botlar için gereksiz.
// Sunucuya daha az chunk göndermesini söyleriz: bekçi/çiftçi 3, madenci 4 (48 blok maden tarar), şef 6.
function viewDistanceFor () {
  if (config.gorusMesafesi) return config.gorusMesafesi
  if (!WORKER) return 6
  return S.role === 'madenci' ? 4 : 3
}

// ---------- Bağlantı ----------
function createBot () {
  bot = mineflayer.createBot({
    host: config.host,
    port: config.port,
    username: USERNAME,
    version: config.version,
    auth: 'offline',
    viewDistance: viewDistanceFor()
  })
  bot.loadPlugin(pathfinder)

  bot.once('spawn', () => {
    log(`Sunucuya girdim: ${config.host}:${config.port} olarak ${bot.username}`)
    // Yol hesabı: tek seferde daha az düşün (işlemci tepe yaparak donmasın), en fazla 3-4 sn hesapla.
    // (pathfinder eklentisi girişten sonra yüklendiği için burada ayarlanır)
    bot.pathfinder.thinkTimeout = WORKER ? 3000 : 4000
    bot.pathfinder.tickTimeout = WORKER ? 15 : 25
    resetState()

    safeMoves = new Movements(bot)
    safeMoves.canDig = false // gezerken hiçbir şey kırmasın
    safeMoves.allow1by1towers = false // blok koyup kule yapmasın
    safeMoves.allowParkour = true
    safeMoves.allowSprinting = true

    digMoves = new Movements(bot)
    digMoves.allow1by1towers = false
    for (const b of bot.registry.blocksArray) {
      if (PROTECTED_PATTERNS.some(p => b.name.includes(p))) digMoves.blocksCantBreak.add(b.id)
    }
    // Köy, ev ve depo çevresinde yol açarken hiçbir blok kırma
    digMoves.exclusionAreasBreak.push((block) => inNoDigZone(block.position) ? 100 : 0)
    bot.pathfinder.setMovements(safeMoves)

    if (WORKER) {
      report('spawn')
      // Meslek emri şeften 'spawn' bildirimine cevap olarak gelir (iki kez uygulanmasın)
    } else if (!conn.greeted || Date.now() - conn.lastEnd > 5 * 60000) {
      // Sadece ilk girişte ya da 5 dakikadan uzun bir aradan sonra selam ver
      conn.greeted = true
      setTimeout(() => say(pick(['Selam millet!', 'Ben geldim!', 'Selam! Komutlar için "bot yardım" yazın.'])), rand(1500, 4000))
    }
    conn.lastSpawn = Date.now()
    // Yardımcılar saniyede 2 kez düşünür (şef 4 kez): savaşta vuruş aralığı zaten 600-800 ms, fark edilmez
    intervals.push(setInterval(safe(brain), WORKER ? 500 : 250))
    intervals.push(setInterval(safe(eatTick), WORKER ? 2000 : 1000))
    intervals.push(setInterval(safe(sleepTick), 5000))
    intervals.push(setInterval(safe(gearTick), 8000))
    if (WORKER) intervals.push(setInterval(safe(statusTick), 4000))
    else intervals.push(setInterval(safe(randomJoke), 60 * 1000))
  })

  if (!WORKER) {
    // Komutlara anında değil, insan gibi kısa bir tepki süresiyle cevap ver
    bot.on('chat', (u, m) => setTimeout(safe(() => onChat(u, m)), rand(250, 900)))
    bot.on('messagestr', safe(onSystemMessage))
    bot.on('playerJoined', safe(onPlayerJoined))
    // Şefe dünyadan haber: biri yattı mı, köye baskın mı geldi?
    const isHuman = (e) => e && e.type === 'player' && e !== bot.entity && e.username && !e.username.startsWith(WORKER_PREFIX)
    bot.on('entitySleep', safe((e) => { if (isHuman(e) && ekip) ekip.onHumanSleep(e.username, true) }))
    bot.on('entityWake', safe((e) => { if (isHuman(e) && ekip) ekip.onHumanSleep(e.username, false) }))
    bot.on('playerLeft', safe((p) => { if (ekip && p && p.username) ekip.onPlayerLeft(p.username) }))
    const raidBar = (bar) => /raid|baskın|baskin/i.test(barTitle(bar))
    bot.on('bossBarCreated', safe((bar) => { if (raidBar(bar) && ekip) ekip.onRaid(true) }))
    bot.on('bossBarUpdated', safe((bar) => { if (raidBar(bar) && ekip) ekip.onRaid(true) }))
    bot.on('bossBarDeleted', safe((bar) => { if (raidBar(bar) && ekip) ekip.onRaid(false) }))
  }
  bot.on('entityHurt', safe(onEntityHurt))
  bot.on('playerCollect', (collector) => { if (collector === bot.entity) setTimeout(safe(gearTick), 500) })

  bot.on('death', () => {
    log('Öldüm, yeniden doğuyorum.')
    S.deathPos = bot.entity?.position?.clone() || null
    if (!WORKER) say(pick(['Ahh öldüm :(', 'Yok artık, öldüm!', 'Bu sayılmaz, lag vardı!']))
    report('dead', { pos: S.deathPos })
    S.target = null
    S.retreating = false
  })
  bot.on('respawn', () => setTimeout(safe(afterRespawn), 1500))
  bot.on('wake', () => {
    S.busy = false
    if (!WORKER) sayOnce('wake', pick(['Günaydın!', 'Günaydın, kahve var mı?', 'Sabah oldu, işe!']), 60000)
    resume()
  })
  bot.on('kicked', (reason) => log('Atıldım:', JSON.stringify(reason)))
  bot.on('error', (err) => log('Hata:', err.message))
  bot.on('end', (reason) => {
    intervals.forEach(clearInterval)
    intervals = []
    report('offline', { reason: String(reason) }) // şef eski durum bilgisiyle karar vermesin
    if (quitting) return
    const now = Date.now()
    // Bu denemede oyuna girebildiyse ne kadar kaldı? Hiç giremediyse 0.
    const lived = conn.lastSpawn > conn.lastEnd ? now - conn.lastSpawn : 0
    conn.lastEnd = now
    // Hiç giremeyen ya da 3 dakikadan kısa kalan bağlantı "hızlı kopma" sayılır: bekleme 10 sn → 30 → 60 → 120 sn
    if (lived < 3 * 60000) conn.quickDrops++
    else conn.quickDrops = 0
    const delay = [10, 10, 30, 60, 120][Math.min(conn.quickDrops, 4)] * 1000 + (WORKER ? rand(0, 5000) : 0)
    log('Bağlantı koptu:', reason, `- ${Math.round(delay / 1000)} sn sonra tekrar bağlanıyorum.` +
      (conn.quickDrops >= 2 ? ' (Sunucu sürekli atıyor, muhtemelen çok yavaş ya da lag var.)' : ''))
    setTimeout(createBot, delay)
  })
}

function barTitle (bar) {
  const t = bar && bar.title
  if (!t) return ''
  if (typeof t === 'string') return t
  try { return (t.toString ? t.toString() : '') + ' ' + JSON.stringify(t.json || t) } catch (e) { return '' }
}

// Şef alarm verince kendisi de savunmaya katılır (yaşa/gez modundaysa), alarm bitince eski işine döner
function leaderDefend (pos) {
  if (pos && (S.mode === 'yasa' || S.mode === 'gez')) {
    S.alarmPrev = S.mode
    S.mode = 'devriye'
    S.patrol = { center: v3(pos), radius: 14 }
    resume()
    bot.pathfinder.setGoal(new GoalNear(pos.x, pos.y, pos.z, 3))
  } else if (!pos && S.alarmPrev) {
    S.mode = S.alarmPrev
    S.alarmPrev = null
    resume()
  }
}

// Hataların botu çökertmemesi için sarmalayıcı
function safe (fn) {
  return (...a) => {
    try {
      const r = fn(...a)
      if (r && r.catch) r.catch(e => log('Hata (async):', e.message))
    } catch (e) { log('Hata:', e.message) }
  }
}

// ---------- Ana döngü ----------
function ownerEntity () {
  return S.owner ? bot.players[S.owner]?.entity : null
}

function isHostile (e) { return e && e.name && HOSTILE.has(e.name) }

function findThreat (center, radius) {
  return bot.nearestEntity(e => isHostile(e) && e.name !== 'creeper' &&
    e.position.distanceTo(center) < radius && Math.abs(e.position.y - center.y) < 6)
}

function hasFood () {
  const foods = bot.registry.foodsByName
  return bot.inventory.items().some(i => foods[i.name] && !BAD_FOOD.has(i.name))
}

function brain () {
  if (!bot.entity || bot.isSleeping || S.busy) return

  // 1) Creeper'dan kaç
  const creeper = bot.nearestEntity(e => e.name === 'creeper' && dist(e) < 5)
  if (creeper) {
    if (!S.fleeing) {
      S.fleeing = true
      S.target = null
      bot.pathfinder.setMovements(safeMoves)
      bot.pathfinder.setGoal(new GoalInvert(new GoalFollow(creeper, 9)), true)
      sayOnce('creeper', pick(['Creeper! Kaçııın!', 'Tsss... yok yok, ben kaçtım!']), 20000)
      report('event', { kind: 'creeper' })
    }
    return
  } else if (S.fleeing) {
    S.fleeing = false
    resume()
  }

  // 2) Canım azsa ve yiyecek yoksa geri çekil (insan gibi: ölmek yerine kaç)
  const danger = bot.nearestEntity(e => isHostile(e) && dist(e) < 10)
  if (bot.health <= 6 && danger && !hasFood()) {
    if (!S.retreating) {
      S.retreating = true
      S.target = null
      bot.pathfinder.setMovements(safeMoves)
      bot.pathfinder.setGoal(new GoalInvert(new GoalFollow(danger, 18)), true)
      sayOnce('retreat', 'Canım çok az, geri çekiliyorum!', 30000)
      report('lowhp', { hp: bot.health, pos: bot.entity.position })
    }
    return
  } else if (S.retreating) {
    if (bot.health > 10 || !danger) { S.retreating = false; resume() } else return
  }

  // 3) Süren kavga
  if (S.target && fightTick()) return

  // 4) Yeni tehdit ara
  let threat = null
  const owner = ownerEntity()
  if (S.mode === 'koru' && owner) threat = findThreat(owner.position, 10)
  else if (S.mode === 'devriye' && S.patrol) {
    const t = findThreat(S.patrol.center, S.patrol.radius)
    if (t && dist(t) < 28) threat = t
  }
  if (!threat) threat = findThreat(bot.entity.position, 4) // kendini koru
  if (threat) return startFight(threat)

  // 5) Moda göre davran
  modeTick(owner)
}

// ---------- Savaş ----------
async function equipWeapon () {
  for (const n of WEAPONS) {
    const it = bot.inventory.items().find(i => i.name === n)
    if (it) {
      if (bot.heldItem?.name !== n) await bot.equip(it, 'hand').catch(() => {})
      return
    }
  }
}

function startFight (entity) {
  if (S.target === entity) return
  S.target = entity
  S.itemTarget = null
  log('Saldırıyorum:', entity.name)
  report('fight', { mob: entity.name, pos: entity.position })
  bot.pathfinder.setMovements(safeMoves)
  bot.pathfinder.setGoal(new GoalFollow(entity, 1.5), true)
  equipWeapon()
}

function fightTick () {
  const t = S.target
  if (!t || !bot.entities[t.id] || t.isValid === false) return endFight()
  const d = dist(t)
  if (d > 24) return endFight()
  if (S.mode === 'devriye' && S.patrol && t.position.distanceTo(S.patrol.center) > S.patrol.radius + 8) return endFight()
  if (S.shooting) return true
  const bow = hasBowAndArrows()
  // Yayı varsa mesafeyi korur, yoksa yanına koşar
  const canShoot = bow && t.name !== 'creeper' && clearShot(t)
  const keep = canShoot ? 7 : 1.5 // atış hattı kapalıysa yakına girip kılıçla vur
  if (bot.pathfinder.goal?.entity !== t || bot.pathfinder.goal?.rangeSq !== keep * keep) bot.pathfinder.setGoal(new GoalFollow(t, keep), true)
  if (canShoot && d > 5 && d < 24 && !S.eating && Date.now() - (S.lastShot || 0) > 1600) { shootAt(t); return true }
  // Okçuya yaklaşırken kalkanı kaldır, vuracağı zaman indir
  const ranged = RANGED_MOBS.has(t.name) && bot.inventory.slots[45]?.name === 'shield'
  if (ranged && d > 3.5 && !S.shieldUp) { bot.activateItem(true); S.shieldUp = true }
  if (S.shieldUp && (d <= 3.5 || !ranged)) { bot.deactivateItem(); S.shieldUp = false }
  // İnsanlar her vuruşu aynı ritimde yapmaz: bekleme süresi hafif rastgele
  if (d < 3.2 && !S.eating && Date.now() - S.lastAttack > rand(600, 800)) {
    bot.lookAt(t.position.offset(0, t.height * 0.8, 0), true)
    bot.attack(t)
    S.lastAttack = Date.now()
  }
  return true
}

const RANGED_MOBS = new Set(['skeleton', 'stray', 'bogged', 'pillager', 'blaze', 'witch'])

function hasBowAndArrows () {
  return bot.inventory.items().some(i => i.name === 'bow') &&
    bot.inventory.items().some(i => i.name === 'arrow' || i.name === 'spectral_arrow' || i.name === 'tipped_arrow')
}

// Atış hattında ya da hedefin yanında oyuncu, köylü, golem, evcil hayvan varsa ok atma.
// (Golemi vurursak bize saldırır; köylüyü vurursak köy bizi sevmez.)
const DONT_HIT = new Set(['villager', 'iron_golem', 'snow_golem', 'wolf', 'cat', 'wandering_trader', 'horse', 'donkey', 'parrot', 'allay'])
function clearShot (t) {
  const a = bot.entity.position.offset(0, 1.6, 0)
  const b = t.position.offset(0, t.height * 0.6, 0)
  const ab = b.minus(a)
  const len2 = ab.dot(ab) || 1
  for (const e of Object.values(bot.entities)) {
    if (e === bot.entity || e === t) continue
    if (!(e.type === 'player' || DONT_HIT.has(e.name))) continue
    const p = e.position.offset(0, (e.height || 1.8) / 2, 0)
    if (p.distanceTo(b) < 3) return false
    const k = Math.max(0, Math.min(1, p.minus(a).dot(ab) / len2))
    if (p.distanceTo(a.plus(ab.scaled(k))) < 1.8) return false
  }
  return true
}

// Yayı ger, hedefe ok düşüşünü hesaba katarak biraz yukarı nişan al, bırak
async function shootAt (t) {
  S.shooting = true
  S.lastShot = Date.now()
  try {
    if (S.shieldUp) { bot.deactivateItem(); S.shieldUp = false }
    const bowItem = bot.inventory.items().find(i => i.name === 'bow')
    await bot.equip(bowItem, 'hand')
    bot.activateItem()
    const start = Date.now()
    while (Date.now() - start < 1000) { // tam gerilme ~1 sn, bu arada hedefi takip et
      if (!bot.entities[t.id]) break
      const d = dist(t)
      await bot.lookAt(t.position.offset(0, t.height * 0.6 + d * d * 0.0016, 0), true)
      await wait(100)
    }
    // Gerilirken biri araya girdiyse oku atmadan indir: yayı bırakmak oku fırlatır,
    // elindeki eşyayı değiştirmek ise atışı iptal eder
    if (!bot.entities[t.id] || !clearShot(t)) { await cancelDraw(); return }
    bot.deactivateItem()
    log('Ok attım:', t.name)
  } catch (e) {
    log('Ok atamadım:', e.message)
  } finally {
    S.shooting = false
    await equipWeapon()
  }
}

async function cancelDraw () {
  const weapon = bot.inventory.items().find(i => WEAPONS.includes(i.name))
  if (weapon) await bot.equip(weapon, 'hand').catch(() => {})
  else bot.setQuickBarSlot((bot.quickBarSlot + 1) % 9)
  log('Atıştan vazgeçtim, arada biri var.')
}

function endFight () {
  if (S.shieldUp) { bot.deactivateItem(); S.shieldUp = false }
  S.target = null
  resume()
  return false
}

function onEntityHurt (entity) {
  if (!bot.entity) return
  const nearAttacker = (center) =>
    bot.nearestEntity(e => isHostile(e) && e.name !== 'creeper' && e.position.distanceTo(center) < 6) ||
    bot.nearestEntity(e => NEUTRAL.has(e.name) && e.position.distanceTo(center) < 4)
  if (entity === bot.entity) {
    const attacker = nearAttacker(bot.entity.position)
    if (attacker) return startFight(attacker)
    const p = bot.nearestEntity(e => e.type === 'player' && dist(e) < 4)
    if (p) sayOnce('hit', pick([`Ay! Neden vuruyorsun ${p.username}?`, `${p.username} dur ya, acıyor!`, `Ne yaptım sana ${p.username}?`]), 15000)
    return
  }
  if (S.mode === 'koru' && entity.username && entity.username === S.owner) {
    const attacker = nearAttacker(entity.position)
    if (attacker) startFight(attacker)
  }
}

// ---------- Modlar ----------
function resume () {
  if (!bot.entity) return
  S.itemTarget = null
  S.nextWander = 0
  const owner = ownerEntity()
  if (S.mode === 'is') return // iş döngüsü kendi halleder
  bot.pathfinder.setMovements(safeMoves)
  if ((S.mode === 'takip' || S.mode === 'koru') && owner) {
    bot.pathfinder.setGoal(new GoalFollow(owner, 2), true)
  } else {
    bot.pathfinder.setGoal(null)
  }
}

function modeTick (owner) {
  const now = Date.now()

  if (S.mode === 'takip' || S.mode === 'koru') {
    if (owner && bot.pathfinder.goal?.entity !== owner) bot.pathfinder.setGoal(new GoalFollow(owner, 2), true)
    if (!bot.pathfinder.isMoving()) idleTick()
    return
  }
  if (S.mode === 'is') return

  // Yerdeki eşyaları topla (gez / dur / devriye / yaşa)
  if (tryPickupItems()) return
  if (S.mode === 'dur') { idleTick(); return }

  if (S.mode === 'yasa' && lifeTick()) return

  // Gezme / devriye
  const moving = bot.pathfinder.isMoving()
  // Devriye bölgesi çok uzaktaysa (ör. ekip botu dünyanın doğuş noktasında girdiyse) önce oraya yürü.
  // Uzun yolda pathfinder parça parça yol bulur; 20 sn'lik "takıldı" sınırı burada uygulanmaz.
  if (S.mode === 'devriye' && S.patrol) {
    const c = S.patrol.center
    const far = Math.hypot(bot.entity.position.x - c.x, bot.entity.position.z - c.z) > S.patrol.radius + 24
    if (far) {
      // Yol hesabı birkaç saniye sürer (bu sırada isMoving false). Hedefi sadece hiç başlamadıysa,
      // 15 sn kıpırdamadıysa (kısmi yolun sonuna geldi) ya da 2 dakikada bir yeniden ver.
      const idle = !moving && now - S.moveStarted > 15000
      if (!S.travelling || idle || now - S.moveStarted > 120000) {
        S.travelling = true
        bot.pathfinder.setMovements(safeMoves)
        bot.pathfinder.setGoal(new GoalNearXZ(c.x, c.z, Math.max(4, Math.floor(S.patrol.radius / 2))))
        S.moveStarted = now
      }
      return
    }
    if (S.travelling) { S.travelling = false; bot.pathfinder.setGoal(null) }
  }
  if (moving && now - S.moveStarted > 20000) bot.pathfinder.setGoal(null) // takıldı
  if (!moving && now > S.nextWander) {
    if (S.mode === 'devriye' && S.patrol) {
      patrolStep(now)
    } else {
      let center = bot.entity.position
      let r = config.wanderRadius
      if (S.mode === 'yasa' && S.home && bot.entity.position.distanceTo(S.home) < 64) { center = S.home; r = config.wanderRadius }
      const x = Math.floor(center.x + (Math.random() * 2 - 1) * r)
      const z = Math.floor(center.z + (Math.random() * 2 - 1) * r)
      bot.pathfinder.setGoal(new GoalNear(x, center.y, z, 2))
      S.moveStarted = now
      // Bazen hemen yürür, bazen uzun uzun etrafa bakar
      S.nextWander = now + (Math.random() < 0.25 ? rand(12000, 25000) : rand(3000, 9000))
    }
  }
  if (!moving) idleTick()
}

// Devriye: bölgenin çevresinde 8 noktalı bir tur atar, noktalarda kısa durup etrafa bakar.
// Arada bölgedeki bir oyuncunun yanına gidip onu da kollar.
function patrolStep (now) {
  const c = S.patrol.center
  const r = S.patrol.radius
  const human = bot.nearestEntity(e => e.type === 'player' && e.username && !e.username.startsWith(WORKER_PREFIX) &&
    Math.hypot(e.position.x - c.x, e.position.z - c.z) < r + 8)
  if (human && Math.random() < 0.2) {
    bot.pathfinder.setGoal(new GoalNear(human.position.x, human.position.y, human.position.z, 3))
    S.moveStarted = now
    S.nextWander = now + rand(4000, 8000)
    return
  }
  if (S.patrolIdx == null) S.patrolIdx = Math.floor(Math.random() * 8)
  S.patrolIdx = (S.patrolIdx + 1) % 8
  const a = (Math.PI * 2 * S.patrolIdx) / 8
  const ring = Math.max(3, r * 0.75)
  const x = Math.floor(c.x + Math.cos(a) * ring)
  const z = Math.floor(c.z + Math.sin(a) * ring)
  bot.pathfinder.setMovements(safeMoves)
  bot.pathfinder.setGoal(new GoalNearXZ(x, z, 2))
  S.moveStarted = now
  S.nextWander = now + rand(1500, 4000) // noktada kısa bir duruş
}

// Dururken insan gibi kıpırdan: oyunculara/hayvanlara bak, etrafı süz, arada zıpla ya da eğil
function idleTick () {
  const now = Date.now()
  if (now < S.nextIdle || S.eating) return
  S.nextIdle = now + rand(1500, 5000)
  const p = bot.nearestEntity(e => e.type === 'player' && dist(e) < 10)
  const r = Math.random()
  if (p && r < 0.6) {
    bot.lookAt(p.position.offset(0, p.height * 0.9, 0)) // force yok: yumuşak dönüş
    // Arada bir eğilip kalkarak selam ver (oyuncuların klasik selamlaşması)
    if (Math.random() < 0.08) crouchWave()
    return
  }
  const animal = bot.nearestEntity(e => e.type === 'animal' && dist(e) < 8)
  if (animal && r < 0.75) return bot.lookAt(animal.position.offset(0, animal.height * 0.7, 0))
  if (r < 0.95) {
    const yaw = bot.entity.yaw + rand(-1.4, 1.4)
    const pitch = rand(-0.35, 0.25)
    return bot.look(yaw, pitch)
  }
  if (r < 0.975) {
    bot.setControlState('jump', true)
    setTimeout(() => bot.setControlState('jump', false), 300)
  } else crouchWave()
}

function crouchWave () {
  let n = 0
  const t = setInterval(() => {
    bot.setControlState('sneak', n % 2 === 0)
    if (++n >= 4) { clearInterval(t); bot.setControlState('sneak', false) }
  }, 220)
}

function tryPickupItems () {
  if (S.itemTarget && bot.entities[S.itemTarget.id] && Date.now() - S.moveStarted < 10000) return true
  S.itemTarget = null
  if (S.noPickupUntil && Date.now() < S.noPickupUntil) return false
  const item = bot.nearestEntity(e => e.name === 'item' && dist(e) < 8 && Math.abs(e.position.y - bot.entity.position.y) < 3)
  if (!item) return false
  S.itemTarget = item
  S.moveStarted = Date.now()
  const p = item.position
  bot.pathfinder.setGoal(new GoalBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)))
  return true
}

// ---------- Kendi kendine yaşama (yasa modu) ----------
// Gerçek bir oyuncu gibi gün içinde ne yapacağına kendisi karar verir:
// gündüz odun keser, kazma yapar, tarlaya bakar, oyuncuların yanına gider; akşam eve döner, gece uyur.
function countItems (pred) {
  return bot.inventory.items().filter(i => pred(i.name)).reduce((a, i) => a + i.count, 0)
}

function lifeTick () {
  const now = Date.now()
  if (bot.pathfinder.isMoving()) return false

  // Akşam/gece: eve dön (uyuma işini sleepTick yapar)
  const t = bot.time.timeOfDay
  if (S.home && t >= 11500 && t <= 23000 && bot.entity.position.distanceTo(S.home) > 12) {
    sayOnce('goinghome', pick(['Hava kararıyor, eve dönüyorum.', 'Akşam oldu, ben eve gidiyorum.']), 10 * 60000)
    bot.pathfinder.setGoal(new GoalNear(S.home.x, S.home.y, S.home.z, 3))
    S.moveStarted = now
    return true
  }
  if (isNight() || now < S.nextActivity) return false
  S.nextActivity = now + rand(90, 240) * 1000

  const logs = countItems(n => n.endsWith('_log'))
  const hasPick = bot.inventory.items().some(i => i.name.endsWith('_pickaxe'))
  const options = []
  if (ALLOW_WOOD && logs < 16) options.push(['odun', 3])
  if (!hasPick) options.push(['kazma', logs >= 3 ? 5 : 0])
  if (bot.findBlock({ matching: bot.registry.blocksByName.farmland.id, maxDistance: 16 })) options.push(['tarla', 2])
  const friend = bot.nearestEntity(e => e.type === 'player' && !e.username?.startsWith(WORKER_PREFIX) && dist(e) < 40 && dist(e) > 6)
  if (friend) options.push(['sohbet', 2])
  options.push(['gez', 3])
  const total = options.reduce((a, o) => a + o[1], 0)
  let r = Math.random() * total
  const choice = options.find(o => (r -= o[1]) < 0)?.[0] || 'gez'
  log('Yaşam kararı:', choice)

  if (choice === 'odun') {
    const n = Math.floor(rand(4, 9))
    runJob('odun', logNames(), n, 'odun', true)
    return true
  }
  if (choice === 'kazma') { ensurePickaxe().catch(() => {}); return true }
  if (choice === 'tarla') { harvestOnce(16).catch(() => {}); return true }
  if (choice === 'sohbet' && friend) {
    bot.pathfinder.setGoal(new GoalFollow(friend, 3))
    S.moveStarted = now
    if (Math.random() < 0.5) setTimeout(() => say(pick(IDLE_LINES)), rand(4000, 9000))
    return true
  }
  return false
}

function logNames () {
  return bot.registry.blocksArray.filter(b => b.name.endsWith('_log') && !b.name.startsWith('stripped_')).map(b => b.name)
}

// ---------- Yemek ----------
function eatTick () {
  if (!bot.entity || S.eating || bot.isSleeping) return
  const hungry = bot.food <= 14 || (bot.health < 12 && bot.food < 20)
  if (!hungry) return
  const foods = bot.registry.foodsByName
  const food = bot.inventory.items()
    .filter(i => foods[i.name] && !BAD_FOOD.has(i.name))
    .sort((a, b) => foods[b.name].foodPoints - foods[a.name].foodPoints)[0]
  if (!food) {
    // Önce yakındaki sandığa bak (5 dakikada bir)
    if (bot.food <= 12 && !S.job && !S.target && S.mode !== 'takip' && S.mode !== 'koru' && Date.now() > (S.nextChestFood || 0)) {
      S.nextChestFood = Date.now() + 5 * 60000
      withdrawFromChest(n => foods[n] && !BAD_FOOD.has(n), 16).catch(() => {})
      return
    }
    if (bot.food <= 6) {
      sayOnce('hungry', 'Çok acıktım, bana biraz yemek atar mısınız?', 5 * 60000)
      report('hungry', { food: bot.food })
    }
    return
  }
  S.eating = true
  ;(async () => {
    try {
      await bot.equip(food, 'hand')
      await bot.consume()
      log('Yedim:', food.name)
    } catch (e) {
      log('Yiyemedim:', e.message)
    } finally {
      S.eating = false
      if (S.target) equipWeapon()
    }
  })()
}

// ---------- Zırh ve kalkan ----------
let gearBusy = false
async function gearTick () {
  if (!bot.entity || gearBusy || S.eating || bot.isSleeping) return
  gearBusy = true
  try {
    for (const a of ARMOR_SLOTS) {
      const tier = (name) => name ? ARMOR_TIERS.findIndex(t => name.startsWith(t + '_')) : -1
      const worn = bot.inventory.slots[a.slot]
      const best = bot.inventory.items()
        .filter(i => i.name.endsWith(a.suffix) && i.name !== 'turtle_helmet')
        .sort((x, y) => tier(y.name) - tier(x.name))[0]
      if (best && tier(best.name) > tier(worn?.name)) {
        await bot.equip(best, a.dest)
        log('Giydim:', best.name)
      }
    }
    const shield = bot.inventory.items().find(i => i.name === 'shield')
    if (shield && !bot.inventory.slots[45]) await bot.equip(shield, 'off-hand')
    await weaponReadyTick()
  } catch (e) {
    log('Zırh giyemedim:', e.message)
  } finally { gearBusy = false }
}

// Devriyedeki/korumadaki bot kılıcını (yoksa baltasını) hep elinde tutar.
// Silahı yoksa bir kere şefe söyler; sonradan kılıç atılınca kuşanıp "aldım" der.
async function weaponReadyTick () {
  const guarding = S.mode === 'devriye' || S.mode === 'koru'
  if (!guarding || S.job || S.shooting || S.eating || S.target) return
  const has = bot.inventory.items().some(i => WEAPONS.includes(i.name))
  if (has) {
    await equipWeapon()
    if (S.noWeaponReported) { S.noWeaponReported = false; report('gotweapon') }
  } else if (!S.noWeaponReported) {
    S.noWeaponReported = true
    report('noweapon')
    if (!WORKER) sayOnce('noweapon', 'Kılıcım yok, nöbet tutuyorum ama biri bana bir kılıç atarsa daha iyi korurum.', 10 * 60000)
  }
}

// ---------- Uyku ----------
function isNight () {
  const t = bot.time.timeOfDay
  return (t >= 12542 && t <= 23459) || bot.thunderState > 0
}

function sleepTick () {
  if (!bot.entity || bot.isSleeping || S.busy || S.target || S.fleeing) return
  if (S.mode === 'is' && S.job?.kind !== 'tarim') return // tarımda gece uyuyabilir
  if (S.mode === 'devriye' || S.mode === 'koru') return // nöbetçi uyumaz
  if (!isNight() || Date.now() < S.nextSleepTry) return
  if (!String(bot.game.dimension).includes('overworld')) return // Nether'de yatak patlar!
  // Boş yataklardan birini seç; ekip botları numaralarına göre farklı yatağa yönelir (hepsi aynı yatağa koşmasın)
  const bedIds = bot.registry.blocksArray.filter(b => bot.isABed(b)).map(b => b.id)
  const beds = bot.findBlocks({ matching: bedIds, maxDistance: S.role === 'uyu' ? 48 : 24, count: 40 })
    .map(p => bot.blockAt(p))
    .filter(b => {
      if (!b || !bot.isABed(b)) return false
      const md = bot.parseBedMetadata(b)
      return md.part && !md.occupied // yatağın baş tarafı, boş olanlar (her yatak bir kez sayılır)
    })
  if (!beds.length) return
  const slot = WORKER ? (parseInt(USERNAME.slice(WORKER_PREFIX.length)) || 0) + (S.bedTries || 0) : (S.bedTries || 0)
  const bed = beds[slot % beds.length]
  S.bedTries = (S.bedTries || 0) + 1
  S.nextSleepTry = Date.now() + 30000
  S.busy = true
  ;(async () => {
    try {
      bot.pathfinder.setMovements(safeMoves)
      await gotoTimeout(new GoalLookAtBlock(bed.position, bot.world), 20000)
      await bot.sleep(bed)
      S.bedTries = 0
      if (!WORKER) say(pick(['İyi geceler! Siz de yatın da gece çabuk geçsin.', 'Ben yattım, gece çabuk geçsin diye siz de yatın.']))
    } catch (e) {
      log('Uyuyamadım:', e.message)
      S.busy = false
      resume()
    }
  })()
}

// Kısa bir yan işten (sandık, eşya toplama) sonra dönülecek mod: "bot dur" dendiyse durmaya devam etsin
function modeToRestore () {
  return S.mode === 'is' ? S.baseMode : S.mode
}

// Sadece kullanıcının "depo burası" dediği yerdeki sandık/variller kullanılır (arkadaşların özel sandığına dokunmaz)
function depotChest () {
  if (!S.depot) return null
  const ids = ['chest', 'trapped_chest', 'barrel'].map(n => bot.registry.blocksByName[n]?.id).filter(x => x != null)
  const list = bot.findBlocks({ matching: ids, point: S.depot, maxDistance: 6, count: 8 })
  return list.length ? bot.blockAt(list[0]) : null
}

// ---------- Ölünce eşyaları geri alma ----------
async function afterRespawn () {
  const dp = S.deathPos
  S.deathPos = null
  report('respawn')
  const canGo = dp && bot.entity && String(bot.game.dimension).includes('overworld') &&
    dp.distanceTo(bot.entity.position) < 150 && dp.y > -60 && S.mode !== 'takip' && S.mode !== 'koru'
  if (!canGo) return WORKER && S.role ? applyRole(S.role, S.roleArgs) : resume()
  say(`Eşyalarım ${Math.round(dp.x)} ${Math.round(dp.y)} ${Math.round(dp.z)} civarında kaldı, almaya gidiyorum.`)
  // "is" modunda bir iş olarak yapılır: beyin açık kalır, yolda creeper'dan kaçar, saldırana karşılık verir.
  // Yolda kavga ya da başka bir emir araya girerse bir daha denemez.
  const prevMode = modeToRestore()
  const job = { kind: 'esya', done: 0 }
  S.job = job
  S.mode = 'is'
  try {
    bot.pathfinder.setMovements(safeMoves)
    await gotoTimeout(new GoalNear(dp.x, dp.y, dp.z, 2), 90000)
    if (S.job === job) await collectDrops(dp, 10)
  } catch (e) {
    log('Eşyalara ulaşamadım:', e.message)
  } finally {
    if (S.job === job) {
      S.job = null
      S.mode = prevMode
      if (WORKER && S.role) applyRole(S.role, S.roleArgs)
      else resume()
    }
  }
}

// ---------- Eşya verme ----------
function isKeepItem (item) {
  return WEAPONS.includes(item.name) || item.name.endsWith('_pickaxe') || item.name.endsWith('_shovel') ||
    item.name === 'shield' || item.name === 'bow' || item.name.endsWith('arrow') || item.name === 'torch' ||
    ARMOR_SLOTS.some(a => item.name.endsWith(a.suffix)) ||
    (bot.registry.foodsByName[item.name] && !BAD_FOOD.has(item.name))
}

async function giveItems (username, all) {
  const target = bot.players[username]?.entity
  if (!target) return say('Seni göremiyorum, yanıma gel.')
  const items = bot.inventory.items().filter(i => all || !isKeepItem(i))
  if (!items.length) return say('Verecek bir şeyim yok.')
  S.busy = true
  try {
    bot.pathfinder.setMovements(safeMoves)
    await gotoTimeout(new GoalFollow(target, 2), 30000)
    await bot.lookAt(target.position.offset(0, target.height, 0), true)
    for (const it of items) { await bot.tossStack(it); await wait(rand(100, 300)) }
    S.noPickupUntil = Date.now() + 20000 // attığını (ya da ekip arkadaşının attığını) geri toplamasın
    say(`Al ${username}, ${items.length} çeşit eşya.`)
  } catch (e) {
    say('Sana ulaşamadım.')
  } finally {
    S.busy = false
    resume()
  }
}

function inventoryText () {
  const counts = {}
  for (const i of bot.inventory.items()) counts[i.name] = (counts[i.name] || 0) + i.count
  const list = Object.entries(counts).map(([n, c]) => `${c} ${n}`)
  return list.length ? list.join(', ') : 'Envanterim boş.'
}

// ---------- İş: odun / maden ----------
async function gotoTimeout (goal, ms) {
  let timer
  try {
    return await Promise.race([
      bot.pathfinder.goto(goal),
      new Promise((_, rej) => { timer = setTimeout(() => { bot.pathfinder.setGoal(null); rej(new Error('zaman aşımı')) }, ms) })
    ])
  } finally { clearTimeout(timer) }
}

// ---------- Yapıları koruma ----------
// Köy (şeften gelir), ev ve depo çevresi kazı yasağı bölgesidir: burada hiçbir blok hedef alınmaz, yol açarken de kırılmaz.
function noDigZones () {
  const zones = []
  const village = WORKER ? S.village : (ekip && ekip.getVillage())
  if (village && village.center) zones.push({ c: village.center, r: (village.radius || 24) + 20 })
  if (S.home) zones.push({ c: S.home, r: 32 })
  if (S.depot) zones.push({ c: S.depot, r: 16 })
  return zones
}
function inNoDigZone (p) {
  for (const z of noDigZones()) {
    if (Math.hypot(p.x - z.c.x, p.z - z.c.z) <= z.r) return true
  }
  return false
}

// Gerçek ağaç mı, ev duvarı/direği mi? Hepsi sağlanmalı:
//  - kütük dik (axis y), kazı yasağı bölgesinde değil
//  - aynı kütük sütununun altında toprak/çim var
//  - sütunun tepesinde oyuncunun koymadığı (persistent=false) doğal yaprak var
//  - sütunun dibinin yanında tahta, cam, kapı gibi oyuncu yapımı blok yok
// Kesmeye başladığımız ağaçların sütunları: alt kütük kesilince üsttekiler de ağaç sayılmaya devam etsin
const approvedTrees = new Set()
function isNaturalLog (pos) {
  const b = bot.blockAt(pos)
  if (!b || inNoDigZone(pos)) return false
  const key = `${pos.x},${pos.z}`
  if (approvedTrees.has(key)) return true
  if (!isNaturalTreeColumn(pos, b)) return false
  if (approvedTrees.size > 300) approvedTrees.clear()
  approvedTrees.add(key)
  return true
}

function isNaturalTreeColumn (pos, b) {
  const props = b.getProperties()
  if (props.axis && props.axis !== 'y') return false
  const sameKind = (x) => x && x.name === b.name
  let bottom = pos.clone()
  for (let i = 0; i < 32 && sameKind(bot.blockAt(bottom.offset(0, -1, 0))); i++) bottom = bottom.offset(0, -1, 0)
  const ground = bot.blockAt(bottom.offset(0, -1, 0))
  if (!ground || !TREE_GROUND.has(ground.name)) return false
  let top = pos.clone()
  for (let i = 0; i < 32 && sameKind(bot.blockAt(top.offset(0, 1, 0))); i++) top = top.offset(0, 1, 0)
  const naturalLeaf = bot.findBlock({
    point: top,
    maxDistance: 3,
    matching: (x) => x && x.name.endsWith('_leaves') && x.getProperties().persistent === false
  })
  if (!naturalLeaf) return false
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      for (let dy = 0; dy <= 2; dy++) {
        const n = bot.blockAt(bottom.offset(dx, dy, dz))
        if (n && n.name !== b.name && PROTECTED_PATTERNS.some(p => n.name.includes(p)) && !n.name.endsWith('_log')) return false
      }
    }
  }
  return true
}

async function collectDrops (pos, radius = 5) {
  await wait(400)
  for (let i = 0; i < 6; i++) {
    const item = bot.nearestEntity(e => e.name === 'item' && e.position.distanceTo(pos) < radius)
    if (!item) return
    const p = item.position
    await gotoTimeout(new GoalBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)), 6000).catch(() => {})
  }
}

// quiet: kendi kararıyla yapılan işlerde chat'i doldurmasın
async function runJob (kind, blockNames, count, label, quiet = false) {
  if (kind === 'odun' && !ALLOW_WOOD) { log('Odun kesmek kapalı (config: odunKes)'); return 0 }
  const ids = blockNames.map(n => bot.registry.blocksByName[n]?.id).filter(x => x != null)
  S.mode = 'is'
  S.target = null
  const job = { kind, count, done: 0 }
  S.job = job
  const failed = new Set()
  if (!quiet) say(`Tamam, ${count} ${label} topluyorum.`)

  while (S.job === job && job.done < count) {
    if (S.target || S.fleeing || S.retreating || S.busy || S.eating || bot.isSleeping) { await wait(500); continue }
    const positions = bot.findBlocks({ matching: ids, maxDistance: 48, count: 80 })
    const pos = positions.find(p => !failed.has(p.toString()) && !inNoDigZone(p) && (kind !== 'odun' || isNaturalLog(p)))
    if (!pos) { if (!quiet) say(`Etrafta başka ${label} bulamadım (köyün ve evin yakınına dokunmuyorum).`); break }
    try {
      // Oduncu ağaca giderken hiçbir şey kırmaz; madenci sadece korunmayan, yasak bölge dışındaki blokları kırar
      bot.pathfinder.setMovements(kind === 'odun' ? safeMoves : digMoves)
      await gotoTimeout(new GoalLookAtBlock(pos, bot.world), 45000)
      if (S.job !== job) break
      const b = bot.blockAt(pos)
      if (!b || !ids.includes(b.type)) continue
      const tool = bot.pathfinder.bestHarvestTool(b)
      if (tool) await bot.equip(tool, 'hand')
      if (!b.canHarvest(bot.heldItem ? bot.heldItem.type : null)) {
        say('Bunu kırmak için uygun kazmam yok. Bana daha iyi bir kazma verir misin?')
        report('needtool', { block: b.name })
        break
      }
      await bot.lookAt(pos.offset(0.5, 0.5, 0.5)) // önce bloğa bak, sonra kaz
      await bot.dig(b, true)
      job.done++
      await collectDrops(pos)
      if (kind === 'maden') await maybePlaceTorch().catch(e => log('Meşale dikemedim:', e.message))
      if (Math.random() < 0.15) await wait(rand(800, 2500)) // ara sıra soluklan
    } catch (e) {
      if (!S.target && !S.fleeing) failed.add(pos.toString())
    }
  }

  const mine = S.job === job
  if (mine) {
    if (!quiet) say(`İş bitti! ${job.done} ${label} kırdım. Almak için "bot ver" yaz.`)
    S.job = null
    S.mode = S.baseMode
  }
  report('jobdone', { kind, done: job.done, count })
  bot.pathfinder.setMovements(safeMoves)
  if (mine) resume()
  return job.done
}

// ---------- Üretim: kazma yapma ----------
function plankNameFor (logName) {
  return logName.replace(/_log$/, '_planks').replace(/_stem$/, '_planks')
}

async function craftItem (name, times = 1, table = null) {
  const item = bot.registry.itemsByName[name]
  if (!item) return false
  const recipe = bot.recipesFor(item.id, null, 1, table)[0]
  if (!recipe) return false
  await bot.craft(recipe, times, table)
  return true
}

// Envanterdeki bir bloğu yanındaki boş zemine koyar (çalışma masası, meşale...)
async function placeItemNear (name, spots = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [2, 0], [0, 2]]) {
  const item = bot.inventory.items().find(i => i.name === name)
  if (!item) return null
  const base = bot.entity.position.floored()
  for (const [dx, dz] of spots) {
    const ground = bot.blockAt(base.offset(dx, -1, dz))
    const above = bot.blockAt(base.offset(dx, 0, dz))
    if (ground && ground.boundingBox === 'block' && above && (above.name === 'air' || above.name === 'cave_air')) {
      await bot.equip(item, 'hand')
      try { await bot.placeBlock(ground, new Vec3(0, 1, 0)) } catch (e) {}
      const placed = bot.blockAt(base.offset(dx, 0, dz))
      if (placed?.name === name) return placed
    }
  }
  return null
}
const placeCraftingTable = () => placeItemNear('crafting_table')

// Madende karanlıksa meşale diker (yoksa kömür + çubukla yapar), böylece mob doğmaz ve yolu bulunur
let lastTorch = null
async function maybePlaceTorch () {
  const feet = bot.blockAt(bot.entity.position.floored())
  if (!feet || feet.skyLight > 0 || feet.light > 4) return
  if (lastTorch && lastTorch.distanceTo(bot.entity.position) < 7) return
  if (!bot.inventory.items().some(i => i.name === 'torch')) {
    const fuel = countItems(n => n === 'coal' || n === 'charcoal')
    if (!fuel) return
    if (countItems(n => n === 'stick') < 1) {
      if (countItems(n => n.endsWith('_planks')) < 2) {
        const log = bot.inventory.items().find(i => i.name.endsWith('_log'))
        if (log) await craftItem(plankNameFor(log.name), 1).catch(() => {})
      }
      await craftItem('stick', 1).catch(() => {})
    }
    if (!(await craftItem('torch', 1).catch(() => false))) return
  }
  const placed = await placeItemNear('torch', [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]])
  if (placed) { lastTorch = placed.position.clone(); log('Meşale diktim.') }
}

// Depodaki sandık/varilden işine yarayan eşyayı alır (aç işçi yemek, kazmasız madenci kazma)
async function withdrawFromChest (pred, max = 64) {
  if (!ALLOW_CHEST) return 0 // sandık erişimi kapalı (config: sandikKullan)
  if (S.job) return 0 // başka iş varken bölme
  const block = depotChest()
  if (!block || block.position.distanceTo(bot.entity.position) > 96) return 0
  const prevMode = modeToRestore()
  const job = { kind: 'depodan', done: 0 }
  S.job = job
  S.mode = 'is'
  let container = null
  try {
    bot.pathfinder.setMovements(safeMoves)
    await gotoTimeout(new GoalLookAtBlock(block.position, bot.world), 30000)
    if (S.job !== job) return 0
    container = await bot.openContainer(block)
    for (const it of container.containerItems().filter(i => pred(i.name))) {
      if (job.done >= max) break
      const n = Math.min(it.count, max - job.done)
      try { await container.withdraw(it.type, null, n); job.done += n } catch (e) { break }
    }
    if (job.done) log(`Sandıktan ${job.done} eşya aldım.`)
    return job.done
  } catch (e) {
    log('Sandıktan alamadım:', e.message)
    return 0
  } finally {
    try { container && container.close() } catch (e) {}
    if (S.job === job) { S.job = null; S.mode = prevMode; resume() }
  }
}

// Odundan tahta, çubuk, çalışma masası ve kazma yapar. Taş varsa taş kazma yapar.
async function ensurePickaxe (upgrade = false) {
  const has = (n) => bot.inventory.items().some(i => i.name === n)
  const anyPick = bot.inventory.items().find(i => i.name.endsWith('_pickaxe'))
  if (anyPick && !(upgrade && anyPick.name === 'wooden_pickaxe' && countItems(n => n === 'cobblestone' || n === 'cobbled_deepslate') >= 3)) return true
  const prevMode = S.mode
  S.mode = 'is'
  try {
    const planks = () => countItems(n => n.endsWith('_planks'))
    let table = bot.findBlock({ matching: bot.registry.blocksByName.crafting_table.id, maxDistance: 16 })
    const need = 3 + 2 + (table ? 0 : 4)
    while (planks() < need) {
      const log = bot.inventory.items().find(i => i.name.endsWith('_log') || i.name.endsWith('_stem'))
      if (!log) break
      if (!(await craftItem(plankNameFor(log.name), 1))) break
    }
    if (countItems(n => n === 'stick') < 2) await craftItem('stick', 1)
    if (!table) {
      if (!has('crafting_table')) await craftItem('crafting_table', 1)
      table = await placeCraftingTable()
    }
    if (!table) { log('Çalışma masası yok/koyamadım'); return false }
    await gotoTimeout(new GoalNear(table.position.x, table.position.y, table.position.z, 2), 20000).catch(() => {})
    if (S.mode !== 'is') return false // yolda başka bir emir geldi
    const stone = countItems(n => n === 'cobblestone' || n === 'cobbled_deepslate')
    const made = (stone >= 3 && await craftItem('stone_pickaxe', 1, table)) || (!anyPick && await craftItem('wooden_pickaxe', 1, table))
    if (made) {
      const p = bot.inventory.items().find(i => i.name.endsWith('_pickaxe'))
      log('Kazma yaptım:', p?.name)
      if (!WORKER) sayOnce('craftpick', pick(['Kendime bir kazma yaptım!', 'Yeni kazmam hazır.']), 10 * 60000)
    }
    return bot.inventory.items().some(i => i.name.endsWith('_pickaxe'))
  } catch (e) {
    log('Kazma yapamadım:', e.message)
    return false
  } finally {
    if (S.mode === 'is' && !S.job) S.mode = prevMode === 'is' ? S.baseMode : prevMode
  }
}

// ---------- Tarım ----------
function ripeCrops (center, radius) {
  const cropIds = Object.keys(CROPS).map(n => bot.registry.blocksByName[n]?.id).filter(x => x != null)
  const inArea = (p) => Math.abs(p.x - center.x) <= radius && Math.abs(p.z - center.z) <= radius && Math.abs(p.y - center.y) <= 4
  return bot.findBlocks({ matching: cropIds, maxDistance: radius + 16, count: 200 })
    .filter(inArea)
    .map(p => bot.blockAt(p))
    .filter(b => b && CROPS[b.name] && b.getProperties().age >= CROPS[b.name].maxAge)
}

// Yaşam modunda: yakındaki olgun ekinleri bir kere biçip yeniden ek
async function harvestOnce (radius) {
  const center = bot.entity.position.floored()
  const list = ripeCrops(center, radius).slice(0, 12)
  if (!list.length) return
  const job = { kind: 'hasat', done: 0 }
  S.job = job
  S.mode = 'is'
  try {
    for (const b of list) {
      if (S.job !== job || S.target || S.fleeing) break
      await gotoTimeout(new GoalNear(b.position.x, b.position.y, b.position.z, 2), 15000).catch(() => {})
      if (S.job !== job) break // araya başka bir emir girdi
      const cur = bot.blockAt(b.position)
      if (cur && cur.name === b.name) await bot.dig(cur, true).catch(() => {})
      await wait(300)
      await plantAt(b.position.offset(0, -1, 0), CROPS[b.name].seed)
      await collectDrops(b.position)
    }
  } finally {
    if (S.job === job) {
      S.job = null
      S.mode = S.baseMode
      resume()
    }
  }
}

// Uzak bir noktaya parça parça yürür (her deneme 90 sn). İptal edilirse ya da 10 denemede varamazsa bırakır.
async function travelTo (center, range, stillWanted) {
  for (let i = 0; i < 10 && stillWanted(); i++) {
    const d = Math.hypot(bot.entity.position.x - center.x, bot.entity.position.z - center.z)
    if (d <= range) return true
    if (S.target || S.fleeing || S.retreating || bot.isSleeping) { await wait(2000); i--; continue }
    bot.pathfinder.setMovements(safeMoves)
    await gotoTimeout(new GoalNearXZ(center.x, center.z, Math.max(3, range - 4)), 90000).catch(() => {})
  }
  return Math.hypot(bot.entity.position.x - center.x, bot.entity.position.z - center.z) <= range
}

async function runFarm (center, radius) {
  S.mode = 'is'
  S.target = null
  const job = { kind: 'tarim', done: 0, planted: 0 }
  S.job = job
  const farmlandId = bot.registry.blocksByName.farmland.id
  const inArea = (p) => Math.abs(p.x - center.x) <= radius && Math.abs(p.z - center.z) <= radius && Math.abs(p.y - center.y) <= 4
  const failed = new Set()
  say(`Tamam, buranın ${radius} blok çevresindeki tarlaya bakıyorum. Durdurmak için "bot dur".`)
  let idleSaid = false
  // Tarla uzaktaysa (ör. ekip botu doğuş noktasında girdiyse) önce oraya yürü
  await travelTo(center, radius + 8, () => S.job === job)

  while (S.job === job) {
    if (S.target || S.fleeing || S.retreating || S.busy || S.eating || bot.isSleeping) { await wait(500); continue }
    bot.pathfinder.setMovements(safeMoves)

    // 1) Olgun ekini biç
    const ripe = ripeCrops(center, radius).find(b => !failed.has(b.position.toString()))
    if (ripe) {
      idleSaid = false
      const crop = CROPS[ripe.name]
      try {
        await gotoTimeout(new GoalNear(ripe.position.x, ripe.position.y, ripe.position.z, 2), 20000)
        if (S.job !== job) break
        const b = bot.blockAt(ripe.position)
        if (b && b.name === ripe.name) await bot.dig(b, true)
        job.done++
        await wait(300)
        await plantAt(ripe.position.offset(0, -1, 0), crop.seed)
        await collectDrops(ripe.position)
      } catch (e) {
        if (!S.target && !S.fleeing) failed.add(ripe.position.toString())
      }
      continue
    }

    // 2) Boş tarla toprağına tohum ek
    const seeds = Object.values(CROPS).map(c => c.seed)
    const haveSeed = seeds.find(s => bot.inventory.items().some(i => i.name === s))
    const empty = haveSeed && bot.findBlocks({ matching: farmlandId, maxDistance: radius + 16, count: 200 })
      .filter(p => inArea(p) && !failed.has(p.toString()))
      .find(p => bot.blockAt(p.offset(0, 1, 0))?.name === 'air')
    if (empty) {
      idleSaid = false
      try {
        await gotoTimeout(new GoalNear(empty.x, empty.y + 1, empty.z, 2), 20000)
        if (S.job !== job) break
        // Envanterde en çok olan tohumu kullan
        const best = seeds
          .map(s => ({ s, c: countItems(n => n === s) }))
          .sort((a, b) => b.c - a.c)[0]
        if (!(await plantAt(empty, best.s))) failed.add(empty.toString())
      } catch (e) {
        if (!S.target && !S.fleeing) failed.add(empty.toString())
      }
      continue
    }

    // 3) Yapacak iş yok, ekinlerin büyümesini bekle
    if (!idleSaid) {
      say(`Tarla tamam (${job.done} biçtim, ${job.planted} ektim). Ekinlerin büyümesini bekliyorum.`)
      idleSaid = true
      failed.clear()
    }
    idleTick()
    await wait(15000)
  }
  bot.pathfinder.setMovements(safeMoves)
}

async function plantAt (farmlandPos, seedName) {
  const ground = bot.blockAt(farmlandPos)
  const above = bot.blockAt(farmlandPos.offset(0, 1, 0))
  if (!ground || ground.name !== 'farmland' || !above || above.name !== 'air') return false
  const seed = bot.inventory.items().find(i => i.name === seedName)
  if (!seed) return false
  await bot.equip(seed, 'hand')
  try {
    await bot.placeBlock(ground, new Vec3(0, 1, 0))
  } catch (e) {
    // Bazen sunucu onayı gecikir; ekildiyse sorun yok
    if (bot.blockAt(farmlandPos.offset(0, 1, 0))?.name === 'air') return false
  }
  if (S.job) S.job.planted++
  return true
}

// ---------- İşçi: meslekler ----------
// Şef bir meslek verir; işçi o mesleği ölse bile sürdürür.
function stopRole () {
  if (S.roleTimer) { clearInterval(S.roleTimer); S.roleTimer = null }
  if (S.pauseTimer) { clearTimeout(S.pauseTimer); S.pauseTimer = null }
  S.job = null
  S.target = null
  S.noPickGuard = false // yeni meslekte kazma durumu yeniden değerlendirilsin
}

function applyRole (role, args = {}) {
  stopRole()
  S.role = role
  S.roleArgs = args
  if (!bot.entity) return
  const center = v3(args.center)
  log('Yeni meslek:', role, JSON.stringify(args))
  // Meslek değişince görüş mesafesini de ayarla (madenci biraz daha uzağı görür)
  const vd = viewDistanceFor()
  if (bot.settings && bot.settings.viewDistance !== vd) { try { bot.setSettings({ viewDistance: vd }) } catch (e) {} }
  switch (role) {
    case 'bekci': // köyde kendi bölgesinde devriye
      S.mode = S.baseMode = 'devriye'
      S.patrol = { center: center || bot.entity.position.clone(), radius: args.radius || 12 }
      break
    case 'muhafiz': // bir oyuncuyu korur
      S.mode = S.baseMode = 'koru'
      S.owner = args.owner
      break
    case 'oduncu':
    case 'madenci':
      S.mode = S.baseMode = 'gez'
      S.roleTimer = setInterval(safe(workLoopTick), 5000)
      break
    case 'ciftci':
      S.baseMode = 'gez'
      runFarm(center || bot.entity.position.floored(), args.radius || 10)
      break
    case 'takip':
      S.mode = S.baseMode = 'takip'
      S.owner = args.owner
      break
    case 'dinlen': // yaralı: güvenli yere gidip canı dolana kadar bekler (saldırana yine karşılık verir)
      S.mode = S.baseMode = 'dur'
      if (center) {
        bot.pathfinder.setMovements(safeMoves)
        bot.pathfinder.setGoal(new GoalNear(center.x, center.y, center.z, 2))
      }
      return
    case 'uyu': // insanlar geceyi atlayabilsin diye yatak bulup yatar
      S.mode = S.baseMode = 'dur'
      S.nextSleepTry = 0
      bot.pathfinder.setGoal(null)
      setTimeout(safe(sleepTick), 500)
      return
    case 'dur':
      S.mode = S.baseMode = 'dur'
      bot.pathfinder.setGoal(null)
      break
    default: // gezgin
      S.role = 'gezgin'
      S.mode = S.baseMode = 'gez'
  }
  resume()
  setTimeout(safe(gearTick), 1500) // bekçi/muhafız olduysa kılıcını hemen eline alsın
}

// Envanter dolunca depodaki sandığa/varile alet, zırh ve yemek dışındakileri bırakır
async function depositToChest () {
  if (!ALLOW_CHEST) return false // sandık erişimi kapalı (config: sandikKullan)
  const block = depotChest()
  if (!block || block.position.distanceTo(bot.entity.position) > 128) return false
  const prevMode = modeToRestore()
  const job = { kind: 'depo', done: 0 }
  S.job = job
  S.mode = 'is'
  let container = null
  try {
    bot.pathfinder.setMovements(safeMoves)
    await gotoTimeout(new GoalLookAtBlock(block.position, bot.world), 60000)
    if (S.job !== job) return false
    container = await bot.openContainer(block)
    for (const it of bot.inventory.items().filter(i => !isKeepItem(i))) {
      try { await container.deposit(it.type, null, it.count); job.done += it.count } catch (e) { break } // sandık doldu
      await wait(rand(80, 200))
    }
    log(`Depoya ${job.done} eşya bıraktım.`)
    report('deposited', { count: job.done })
    return job.done > 0
  } catch (e) {
    log('Depoya bırakamadım:', e.message)
    return false
  } finally {
    try { container && container.close() } catch (e) {}
    if (S.job === job) { S.job = null; S.mode = prevMode }
  }
}

// Kazması olmayan madenci: köy merkezinde devriye gezer (bekçi gibi), yere atılan kazmayı toplar.
// workLoopTick her 5 sn'de kazma geldi mi diye bakar; gelince madene döner.
function guardUntilPickaxe () {
  if (S.noPickGuard) return
  S.noPickGuard = true
  report('needtool', { block: 'pickaxe', guarding: true })
  const v = S.village
  const center = v && v.center ? v3(v.center) : bot.entity.position.clone()
  S.mode = 'devriye'
  S.patrol = { center, radius: Math.max(10, Math.min(20, (v && v.radius) || 14)) }
  S.noPickupUntil = 0
  resume()
}

let workLoopRunning = false
async function workLoopTick () {
  if (workLoopRunning || S.job || S.busy || S.target || bot.isSleeping || !bot.entity) return
  workLoopRunning = true
  try {
    if (bot.inventory.emptySlotCount() < 6) {
      if (!(await depositToChest())) { report('full'); await wait(60000); return }
    }
    // Kazmasız madenci boş durmasın: kazma gelene kadar köyde nöbet tutar
    if (S.role === 'madenci') {
      const hasPick = () => bot.inventory.items().some(i => i.name.endsWith('_pickaxe'))
      if (!hasPick()) {
        await withdrawFromChest(n => n.endsWith('_pickaxe'), 1) // sandık kapalıysa hiçbir şey yapmaz
        await gearTick()
      }
      if (!hasPick() && countItems(n => n.endsWith('_log') || n.endsWith('_planks')) > 0) await ensurePickaxe(true)
      if (!hasPick() && ALLOW_WOOD) {
        await runJob('odun', logNames(), 3, 'odun', true)
        await ensurePickaxe()
      }
      if (!hasPick()) { guardUntilPickaxe(); return }
      if (S.noPickGuard) {
        S.noPickGuard = false
        S.mode = S.baseMode = 'gez'
        report('gottool')
        resume()
      }
    }
    // Şef her oduncuya/madenciye ayrı bir çalışma bölgesi verir; oraya uzaksa önce oraya yürür
    const zone = S.roleArgs.zone
    if (zone && Math.hypot(bot.entity.position.x - zone.x, bot.entity.position.z - zone.z) > 40) {
      bot.pathfinder.setMovements(safeMoves)
      await gotoTimeout(new GoalNearXZ(zone.x, zone.z, 6), 90000).catch(() => {})
      return
    }
    if (S.role === 'oduncu') {
      if (!ALLOW_WOOD) { report('nowood'); applyRole('gezgin', {}); return } // odun kesmek kapalı: gezgin ol
      const done = await runJob('odun', logNames(), S.roleArgs.count || 16, 'odun', true)
      if (!done) await wait(30000) // yakında ağaç yok, gezinip tekrar bakar
    } else if (S.role === 'madenci') {
      // (kazma kontrolü yukarıda; buraya kazmayla gelinir) tahta kazmayı taş kazmaya yükseltmeyi dene
      await ensurePickaxe(true)
      const pickName = bot.inventory.items().find(i => i.name.endsWith('_pickaxe'))?.name
      if (pickName === 'wooden_pickaxe' && countItems(n => n === 'cobblestone') < 3) {
        await runJob('maden', ['stone'], 3, 'taş', true)
        await ensurePickaxe(true)
        return
      }
      const ore = ORES[S.roleArgs.ore] ? S.roleArgs.ore : 'komur'
      const done = await runJob('maden', ORES[ore], S.roleArgs.count || 8, ore, true)
      if (!done) await wait(30000) // etrafta maden yok, biraz bekle
    }
  } finally { workLoopRunning = false }
}

// Şefin raporu ve kararları için önemli eşyaların özeti
const LOOT_GROUPS = {
  odun: n => n.endsWith('_log'),
  taş: n => n === 'cobblestone' || n === 'cobbled_deepslate',
  kömür: n => n === 'coal',
  demir: n => n === 'raw_iron' || n === 'iron_ingot',
  bakır: n => n === 'raw_copper',
  altın: n => n === 'raw_gold' || n === 'gold_ingot',
  elmas: n => n === 'diamond',
  ekin: n => ['wheat', 'carrot', 'potato', 'beetroot'].includes(n),
  yemek: n => !!bot.registry.foodsByName[n] && !BAD_FOOD.has(n),
  kazma: n => n.endsWith('_pickaxe')
}
function lootSummary () {
  const out = {}
  for (const [k, pred] of Object.entries(LOOT_GROUPS)) {
    const c = countItems(pred)
    if (c) out[k] = c
  }
  return out
}

function statusTick () {
  if (!bot.entity) return
  const p = bot.entity.position
  const hostiles = Object.values(bot.entities).filter(e => isHostile(e) && dist(e) < 16).length
  report('status', {
    role: S.role,
    mode: S.mode,
    hp: Math.round(bot.health),
    food: bot.food,
    pos: { x: Math.round(p.x), y: Math.round(p.y), z: Math.round(p.z) },
    fighting: S.target?.name || null,
    hostiles,
    job: S.job ? { kind: S.job.kind, done: S.job.done, count: S.job.count } : null,
    sleeping: bot.isSleeping,
    free: bot.inventory.emptySlotCount(),
    inv: lootSummary()
  })
}

// Başka bir ekip arkadaşına eşya götürüp atar (aç olana yemek, kazmasız madenciye kazma/odun)
const SHARE_PRED = {
  yemek: n => !!bot.registry.foodsByName[n] && !BAD_FOOD.has(n),
  kazma: n => n.endsWith('_pickaxe'),
  odun: n => n.endsWith('_log')
}
async function shareItems (to, what, count) {
  const target = bot.players[to]?.entity
  const pred = SHARE_PRED[what]
  if (!target || !pred) return report('sharefail', { to, what })
  let items = bot.inventory.items().filter(i => pred(i.name))
  if (what === 'kazma') items = items.sort((a, b) => a.type - b.type).slice(0, 1) // kendine en iyisini sakla
  if (!items.length) return report('sharefail', { to, what })
  // "is" modunda bir iş olarak: yolda saldırılırsa karşılık verebilsin (busy beyni kapatırdı)
  const prevMode = modeToRestore()
  const job = { kind: 'paylas', done: 0 }
  S.job = job
  S.mode = 'is'
  try {
    bot.pathfinder.setMovements(safeMoves)
    await gotoTimeout(new GoalFollow(target, 2), 45000)
    if (S.job !== job) return report('sharefail', { to, what })
    await bot.lookAt(target.position.offset(0, target.height, 0), true)
    let left = count
    for (const it of items) {
      if (left <= 0) break
      const n = Math.min(left, it.count)
      await bot.toss(it.type, null, n)
      left -= n
      await wait(rand(100, 250))
    }
    S.noPickupUntil = Date.now() + 20000
    report('shared', { to, what, count: count - left })
  } catch (e) {
    report('sharefail', { to, what })
  } finally {
    if (S.job === job) {
      S.job = null
      // İşçi mesleğine (çiftçi döngüsü dahil) baştan döner
      if (WORKER && S.role) applyRole(S.role, S.roleArgs)
      else { S.mode = prevMode; resume() }
    }
  }
}

// Biri bize eşya getirecek: işi kısa süre bırak, olduğun yerde dur ve yere atılanı topla
function pauseForPickup (ms) {
  const role = S.role
  const args = S.roleArgs
  stopRole()
  S.mode = 'dur'
  S.noPickupUntil = 0
  bot.pathfinder.setGoal(null)
  S.pauseTimer = setTimeout(() => { S.pauseTimer = null; if (S.role === role) applyRole(role, args) }, ms || 25000)
}

// Şeften gelen emirler
function onOrder (msg) {
  if (!msg || typeof msg !== 'object') return
  if (msg.type === 'quit') {
    quitting = true
    stopRole()
    try { bot.quit('Şef görevden aldı') } catch (e) {}
    setTimeout(() => process.exit(0), 1500)
    return
  }
  if (msg.type === 'depot') { S.depot = msg.pos ? v3(msg.pos) : null; return }
  if (msg.type === 'village') { S.village = msg.village || null; return } // kazı yasağı bölgesi için
  if (!bot || !bot.entity) { if (msg.type === 'role') { S.role = msg.role; S.roleArgs = msg.args || {} } return }
  if (msg.type === 'role') return applyRole(msg.role, msg.args || {})
  if (msg.type === 'goto') {
    // Geçici görev: bir noktaya git, orada kısa süre devriye at, sonra mesleğine dön
    const p = v3(msg.pos)
    const role = S.role
    const args = S.roleArgs
    stopRole()
    S.mode = 'devriye'
    S.patrol = { center: p, radius: msg.radius || 8 }
    bot.pathfinder.setMovements(safeMoves)
    bot.pathfinder.setGoal(new GoalNear(p.x, p.y, p.z, 2))
    S.moveStarted = Date.now()
    S.pauseTimer = setTimeout(() => { S.pauseTimer = null; if (S.role === role && S.patrol?.center === p) applyRole(role, args) }, msg.ms || 45000)
    return
  }
  if (msg.type === 'give') return giveItems(msg.to, !!msg.all)
  if (msg.type === 'share') return shareItems(msg.to, msg.what, msg.count || 4)
  if (msg.type === 'receive') return pauseForPickup(msg.ms)
}

// Sunucuya bağlanmadan önce de çalışan emirler (ping/rol kaydı)
function onOrderSafe (msg) {
  if (msg && msg.type === 'ping') return report('pong', { online: !!bot?.entity })
  onOrder(msg)
}

// Oyuncu görüş mesafesinde değilse: nerede olduğumu da söyle ki bana gelebilsin
function farText () {
  const p = bot.entity.position
  return `Seni göremiyorum, çok uzaktasın. Ben ${Math.round(p.x)} ${Math.round(p.y)} ${Math.round(p.z)} civarındayım.`
}

// ---------- Chat (sadece şef) ----------
function onChat (username, message) {
  if (username === bot.username || username.startsWith(WORKER_PREFIX)) return
  const msg = message.toLowerCase().trim()
  const mentioned = msg.includes('bot') || msg.includes('claude')

  if (mentioned && /\b(selam|merhaba|sa|slm|hey)\b/.test(msg)) return say(pick(GREETINGS).replace('{n}', username))
  if (mentioned && /(nasılsın|nasilsin|naber|napıyorsun|napiyorsun|ne yapıyorsun)/.test(msg)) {
    return say(pick(HOW_ARE_YOU).replace('{a}', MODE_TEXT[S.mode] || 'takılıyorum'))
  }
  if (mentioned && /(teşekkür|tesekkur|sağol|sagol|eyvallah|eyw|tşk)/.test(msg)) return say(pick(THANKS))
  if (/^iyi geceler/.test(msg)) return sayOnce('gn', `İyi geceler ${username}!`, 30000)

  // Yardımcıya ismiyle seslenme: "claude_3 gel", "claude_3 madenci demir"
  const prefixLow = WORKER_PREFIX.toLowerCase()
  if (msg.startsWith(prefixLow) && ekip) {
    const [name, ...rest] = msg.split(/\s+/)
    if (/^\d+$/.test(name.slice(prefixLow.length))) return ekip.direct(username, name, rest, bot.players[username]?.entity)
  }
  // Şefe "bot ..." yerine ismiyle de seslenilebilir: "claude gel"
  const myName = bot.username.toLowerCase() + ' '
  let body = null
  if (msg.startsWith('bot ')) body = msg.slice(4)
  else if (msg.startsWith(myName)) body = msg.slice(myName.length)
  if (body === null) return
  const cmd = body.trim()
  const parts = cmd.split(/\s+/)
  const player = bot.players[username]?.entity

  const stopJob = () => { S.job = null; S.target = null; S.alarmPrev = null } // kullanıcı emri alarm dönüşünü iptal eder

  if (parts[0] === 'ekip') {
    if (!ekip) return say('Ekip özelliği yüklenemedi.')
    return ekip.command(username, parts.slice(1), player)
  }

  if (cmd === 'yardım' || cmd === 'yardim') {
    say('Hareket: bot gel | takip | gez | yaşa | dur | nerdesin | zıpla', true)
    say('Koruma: bot koru (seni korur) | bot burayı koru [yarıçap] (devriye)', true)
    say(`İş: ${ALLOW_WOOD ? 'bot odun kes [sayı] | ' : ''}bot demir bul [sayı] | bot kazma yap | bot tarla [yarıçap]`, true)
    say(`Ev: bot ev burası | bot eve git${ALLOW_CHEST ? ' | bot depo burası (ortak sandık)' : ''}. Diğer: bot ver | hepsini ver | envanter | saat | hava | espri`, true)
    say('Ekip: bot ekip kur [5-10] | ekip ekle [sayı] [meslek] | ekip durum | ekip köy koru [yarıçap] | ekip yardım', true)
  } else if (cmd === 'gel') {
    if (!player) return say(farText())
    stopJob()
    S.mode = 'dur'
    bot.pathfinder.setMovements(safeMoves)
    bot.pathfinder.setGoal(new GoalNear(player.position.x, player.position.y, player.position.z, 1))
    say(pick(['Geliyorum!', 'Tamam, geliyorum.', 'Hemen!']))
  } else if (cmd === 'takip' || cmd === 'takip et') {
    if (!player) return say(farText())
    stopJob()
    S.mode = 'takip'
    S.owner = username
    resume()
    say(`Seni takip ediyorum ${username}.`)
  } else if (cmd === 'koru' || cmd === 'beni koru') {
    if (!player) return say(farText())
    stopJob()
    S.mode = 'koru'
    S.owner = username
    resume()
    say(`Korumanım ${username}! Sana yaklaşan mobu keserim.`)
  } else if (parts[0] === 'burayı' || parts[0] === 'burayi') {
    // bot burayı koru [yarıçap]
    const r = Math.min(40, Math.max(5, parseInt(parts[2]) || 15))
    const center = (player || bot.entity).position.clone()
    stopJob()
    S.mode = 'devriye'
    S.patrol = { center, radius: r }
    resume()
    say(`Burayı koruyorum (${Math.round(center.x)} ${Math.round(center.z)}, ${r} blok). Mob giremez!`)
  } else if (cmd === 'gez') {
    stopJob()
    S.mode = S.baseMode = 'gez'
    resume()
    say('Etrafı geziyorum.')
  } else if (cmd === 'yaşa' || cmd === 'yasa' || cmd === 'serbest') {
    stopJob()
    S.mode = S.baseMode = 'yasa'
    S.nextActivity = Date.now() + 5000
    resume()
    say('Tamam, kendi kendime takılıyorum. Odun keserim, gezerim, akşam eve dönerim.')
  } else if (cmd === 'dur') {
    stopJob()
    S.mode = 'dur'
    S.owner = null
    bot.pathfinder.setGoal(null)
    say('Durdum.')
  } else if (cmd === 'ev burası' || cmd === 'ev burasi' || cmd === 'evin burası' || cmd === 'evin burasi') {
    S.home = (player || bot.entity).position.floored()
    say(`Tamam, evim artık burası (${S.home.x} ${S.home.y} ${S.home.z}). Akşamları buraya dönerim.`)
    if (ekip) ekip.setHome(S.home)
  } else if (cmd === 'depo burası' || cmd === 'depo burasi') {
    if (!ALLOW_CHEST) return say('Sandık kullanmam kapalı, hiçbir sandığa dokunmuyoruz. Açmak için config.json\'da "sandikKullan": true yapın.')
    S.depot = (player || bot.entity).position.floored()
    const ch = depotChest()
    say(ch ? `Tamam, depo burası (${S.depot.x} ${S.depot.y} ${S.depot.z}). Ekip fazlalıkları buraya bırakacak, yemeği buradan alacak.`
      : 'Depo burası olsun ama 6 blok içinde sandık ya da varil göremiyorum. Bir sandık koyar mısın?')
    if (ekip) ekip.setDepot(S.depot)
  } else if (cmd === 'eve git' || cmd === 'eve dön' || cmd === 'eve don') {
    if (!S.home) return say('Evim yok ki! Önce "bot ev burası" de.')
    stopJob()
    S.mode = 'dur'
    bot.pathfinder.setMovements(safeMoves)
    bot.pathfinder.setGoal(new GoalNear(S.home.x, S.home.y, S.home.z, 2))
    say('Eve gidiyorum.')
  } else if (cmd === 'nerdesin' || cmd === 'neredesin') {
    const p = bot.entity.position
    say(`Buradayım: ${Math.round(p.x)} ${Math.round(p.y)} ${Math.round(p.z)}`)
  } else if (cmd === 'zıpla' || cmd === 'zipla') {
    bot.setControlState('jump', true)
    setTimeout(() => bot.setControlState('jump', false), 500)
  } else if (cmd === 'ver') {
    giveItems(username, false)
  } else if (cmd === 'hepsini ver') {
    giveItems(username, true)
  } else if (cmd === 'envanter') {
    say(inventoryText().slice(0, 250))
  } else if (cmd === 'kazma yap') {
    say('Bakalım, kazma yapmaya çalışıyorum.')
    ensurePickaxe(true).then(ok => say(ok ? 'Kazma hazır!' : 'Kazma yapamadım, odunum yok. "bot odun kes 3" de, sonra tekrar dene.'))
  } else if (cmd === 'saat') {
    const t = bot.time.timeOfDay
    const h = (Math.floor(t / 1000) + 6) % 24
    const m = Math.floor((t % 1000) * 60 / 1000)
    say(`Oyunda saat ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}${isNight() ? ', gece oldu, dikkat!' : '.'}`)
  } else if (cmd === 'hava') {
    if (bot.thunderState > 0) say('Fırtına var! Dışarı çıkmayın, gök gürültüsü korkunç.')
    else if (bot.isRaining) say('Yağmur yağıyor. Şemsiye yok, ama en azından tarlalar sulanıyor.')
    else say('Hava açık, güzel bir gün!')
  } else if (cmd === 'espri' || cmd === 'şaka' || cmd === 'saka') {
    say(pick(JOKES))
  } else if (parts[0] === 'tarla' || parts[0] === 'tarım' || parts[0] === 'tarim') {
    // bot tarla [yarıçap]
    const r = Math.min(30, Math.max(3, parseInt(parts[1]) || 10))
    const center = (player || bot.entity).position.floored()
    stopJob()
    runFarm(center, r)
  } else if (parts[0] === 'odun') {
    // bot odun kes [sayı]
    if (!ALLOW_WOOD) return say('Odun kesmem kapalı (yapılara zarar vermeyeyim diye). Açmak için config.json\'da "odunKes": true yapın.')
    const n = Math.min(64, parseInt(parts[2]) || 10)
    stopJob()
    runJob('odun', logNames(), n, 'odun')
  } else if (parts[1] === 'bul' || parts[1] === 'kaz') {
    // bot demir bul [sayı]
    const key = ORE_ALIASES[parts[0]]
    if (!key) return say('Hangi maden? kömür, demir, bakır, altın, elmas, redstone, lapis, zümrüt')
    if (!bot.inventory.items().some(i => i.name.endsWith('_pickaxe'))) return say('Kazmam yok! Bana bir kazma ver ya da "bot kazma yap" de.')
    const n = Math.min(64, parseInt(parts[2]) || 8)
    stopJob()
    runJob('maden', ORES[key], n, parts[0])
  } else {
    sayOnce('unknown', pick(['Onu anlamadım. "bot yardım" yazabilirsin.', 'Hı? "bot yardım" yaz, ne yapabildiğimi göstereyim.']), 20000)
  }
}

// ---------- Ölüm mesajları, karşılama ve rastgele espri (sadece şef) ----------
function onSystemMessage (message) {
  if (!bot.entity) return
  const name = Object.keys(bot.players).find(n => n !== bot.username && message.startsWith(n + ' '))
  if (!name || name.startsWith(WORKER_PREFIX)) return
  if (!DEATH_WORDS.some(w => message.includes(w))) return
  setTimeout(() => say(pick(ROASTS).replace('{n}', name)), rand(1500, 3000))
}

function onPlayerJoined (player) {
  if (!bot.entity || Date.now() - S.spawnedAt < 10000) return // ilk girişteki oyuncu listesini sayma
  const n = player.username
  if (n === bot.username || n.startsWith(WORKER_PREFIX)) return
  setTimeout(() => sayOnce('join_' + n, pick(GREETINGS).replace('{n}', n), 10 * 60000), rand(2000, 5000))
}

let nextJoke = Date.now() + rand(15, 25) * 60000
function randomJoke () {
  if (Date.now() < nextJoke) return
  nextJoke = Date.now() + rand(15, 25) * 60000
  const others = Object.keys(bot.players).filter(n => n !== bot.username && !n.startsWith(WORKER_PREFIX))
  if (others.length) say(Math.random() < 0.7 ? pick(JOKES) : pick(IDLE_LINES))
}

// ---------- Başlat ----------
if (WORKER) {
  if (process.env.EKIP_ROLE) {
    try { const r = JSON.parse(process.env.EKIP_ROLE); S.role = r.role; S.roleArgs = r.args || {} } catch (e) {}
  }
  process.on('message', safe(onOrderSafe))
  report('hello', { pid: process.pid })
  process.on('disconnect', () => { quitting = true; try { bot.quit() } catch (e) {} process.exit(0) }) // şef kapandıysa biz de çıkalım
} else {
  try {
    ekip = require('./ekip').createEkip({
      say,
      log,
      config,
      prefix: WORKER_PREFIX,
      getBot: () => bot,
      getHome: () => S.home,
      getDepot: () => S.depot,
      onAlarm: (pos) => { try { if (bot && bot.entity) leaderDefend(pos) } catch (e) { log('Savunma hatası:', e.message) } }
    })
  } catch (e) { log('Ekip yüklenemedi:', e.message) }
}

createBot()
