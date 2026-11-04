// Claude - arkadaş sunucusunda gezen, savaşan, yiyen, uyuyan, maden kazan bot
const mineflayer = require('mineflayer')
const { pathfinder, Movements, goals } = require('mineflayer-pathfinder')
const { Vec3 } = require('vec3')
const config = require('./config.json')

const { GoalNear, GoalFollow, GoalBlock, GoalInvert, GoalLookAtBlock } = goals

// ---------- Sabitler ----------
const HOSTILE = new Set([
  'zombie', 'husk', 'drowned', 'zombie_villager', 'skeleton', 'stray', 'bogged', 'wither_skeleton',
  'spider', 'cave_spider', 'creeper', 'witch', 'slime', 'magma_cube', 'phantom', 'pillager',
  'vindicator', 'evoker', 'ravager', 'vex', 'silverfish', 'endermite', 'blaze', 'ghast',
  'guardian', 'elder_guardian', 'hoglin', 'zoglin', 'piglin_brute', 'breeze', 'shulker'
])
// Sadece bize vurursa karşılık verilecek nötr moblar
const NEUTRAL = new Set(['enderman', 'zombified_piglin', 'piglin', 'wolf', 'bee', 'llama', 'polar_bear', 'iron_golem', 'spider'])

const WEAPONS = [
  'netherite_sword', 'diamond_sword', 'iron_sword', 'stone_sword', 'golden_sword', 'wooden_sword',
  'netherite_axe', 'diamond_axe', 'iron_axe', 'stone_axe', 'golden_axe', 'wooden_axe'
]
const BAD_FOOD = new Set(['rotten_flesh', 'spider_eye', 'poisonous_potato', 'pufferfish', 'chicken', 'suspicious_stew', 'chorus_fruit'])

// Maden kazarken yolda kırmasın diye korunan yapı blokları
const PROTECTED_PATTERNS = [
  '_planks', 'glass', 'brick', 'wool', 'carpet', 'door', 'chest', 'barrel', '_bed', 'furnace',
  'crafting_table', 'bookshelf', 'concrete', 'terracotta', 'fence', 'wall', 'stairs', 'slab',
  'lantern', 'torch', 'sign', 'shulker_box', 'quartz', 'polished_', 'smooth_', 'chiseled_', 'hopper',
  'anvil', 'beacon', 'enchanting_table', 'jukebox', 'note_block', 'rail', 'ladder', 'trapdoor', 'stripped_'
]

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
  "Saygı duruşu: {n}. Eşyaları da büyük ihtimalle lavda.",
  '{n}, ölüm ekranını o kadar seviyorsun ki oraya ev yapacaksın galiba.',
  'Üzülme {n}, en azından respawn tuşu çalışıyor.',
  '{n} için bir dakikalık sessizlik... tamam yeter.',
  '{n} öldü. Ama geçen seferki daha yaratıcıydı.'
]
const DEATH_WORDS = [
  'was slain', 'was shot', 'drowned', 'blew up', 'was blown up', 'fell', 'hit the ground', 'burned',
  'went up in flames', 'tried to swim in lava', 'died', 'starved', 'suffocated', 'was killed',
  'was pricked', 'experienced kinetic', 'froze', 'was squished', 'withered', 'was impaled',
  'was fireballed', 'discovered the floor was lava', 'walked into', 'was struck by lightning',
  'was squashed', 'was stung', 'was obliterated', 'went off with a bang', 'was poked', 'didn\'t want to live'
]

// ---------- Durum ----------
let bot
let intervals = []
const S = {}
function resetState () {
  Object.assign(S, {
    mode: 'gez', // gez | takip | koru | devriye | dur | is
    owner: null,
    patrol: null, // { center, radius }
    target: null,
    lastAttack: 0,
    fleeing: false,
    eating: false,
    busy: false, // uyurken / yatağa giderken / eşya verirken
    itemTarget: null,
    moveStarted: 0,
    nextWander: 0,
    nextSleepTry: 0,
    job: null
  })
}
resetState()

const lastSaid = {}
function sayOnce (key, text, ms) {
  const now = Date.now()
  if (lastSaid[key] && now - lastSaid[key] < ms) return
  lastSaid[key] = now
  bot.chat(text)
}
const wait = (ms) => new Promise(r => setTimeout(r, ms))
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)]
function log (...a) { console.log(new Date().toLocaleTimeString(), ...a) }
const dist = (e) => e.position.distanceTo(bot.entity.position)

let safeMoves, digMoves

// ---------- Bağlantı ----------
function createBot () {
  bot = mineflayer.createBot({
    host: config.host,
    port: config.port,
    username: config.username,
    version: config.version,
    auth: 'offline'
  })
  bot.loadPlugin(pathfinder)

  bot.once('spawn', () => {
    log(`Sunucuya girdim: ${config.host}:${config.port} olarak ${bot.username}`)
    resetState()

    safeMoves = new Movements(bot)
    safeMoves.canDig = false // gezerken hiçbir şey kırmasın
    safeMoves.allow1by1towers = false // blok koyup kule yapmasın
    safeMoves.allowParkour = true

    digMoves = new Movements(bot)
    digMoves.allow1by1towers = false
    for (const b of bot.registry.blocksArray) {
      if (PROTECTED_PATTERNS.some(p => b.name.includes(p))) digMoves.blocksCantBreak.add(b.id)
    }
    bot.pathfinder.setMovements(safeMoves)

    bot.chat('Selam! Ben Claude. Komutlar için "bot yardım" yaz.')
    intervals.push(setInterval(safe(brain), 250))
    intervals.push(setInterval(safe(eatTick), 1000))
    intervals.push(setInterval(safe(sleepTick), 5000))
    intervals.push(setInterval(safe(randomJoke), 60 * 1000))
  })

  bot.on('chat', safe(onChat))
  bot.on('messagestr', safe(onSystemMessage))
  bot.on('entityHurt', safe(onEntityHurt))

  bot.on('death', () => {
    log('Öldüm, yeniden doğuyorum.')
    bot.chat('Ahh öldüm :(')
    S.target = null
  })
  bot.on('respawn', () => setTimeout(() => resume(), 1000))
  bot.on('wake', () => {
    S.busy = false
    sayOnce('wake', 'Günaydın!', 60000)
    resume()
  })
  bot.on('kicked', (reason) => log('Atıldım:', JSON.stringify(reason)))
  bot.on('error', (err) => log('Hata:', err.message))
  bot.on('end', (reason) => {
    log('Bağlantı koptu:', reason, '- 10 sn sonra tekrar bağlanıyorum.')
    intervals.forEach(clearInterval)
    intervals = []
    setTimeout(createBot, 10000)
  })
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
      sayOnce('creeper', 'Creeper! Kaçııın!', 20000)
    }
    return
  } else if (S.fleeing) {
    S.fleeing = false
    resume()
  }

  // 2) Süren kavga
  if (S.target && fightTick()) return

  // 3) Yeni tehdit ara
  let threat = null
  const owner = ownerEntity()
  if (S.mode === 'koru' && owner) threat = findThreat(owner.position, 10)
  else if (S.mode === 'devriye' && S.patrol) {
    const t = findThreat(S.patrol.center, S.patrol.radius)
    if (t && dist(t) < 24) threat = t
  }
  if (!threat) threat = findThreat(bot.entity.position, 4) // kendini koru
  if (threat) return startFight(threat)

  // 4) Moda göre davran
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
  if (bot.pathfinder.goal?.entity !== t) bot.pathfinder.setGoal(new GoalFollow(t, 1.5), true)
  if (d < 3.2 && !S.eating && Date.now() - S.lastAttack > 650) {
    bot.lookAt(t.position.offset(0, t.height * 0.8, 0), true)
    bot.attack(t)
    S.lastAttack = Date.now()
  }
  return true
}

function endFight () {
  S.target = null
  resume()
  return false
}

function onEntityHurt (entity) {
  if (!bot.entity) return
  if (entity === bot.entity) {
    // Bana kim vurdu? En yakın mob
    const attacker = bot.nearestEntity(e => (isHostile(e) || NEUTRAL.has(e.name)) && e.name !== 'creeper' && dist(e) < 6)
    if (attacker) return startFight(attacker)
    const p = bot.nearestEntity(e => e.type === 'player' && dist(e) < 4)
    if (p) sayOnce('hit', `Ay! Neden vuruyorsun ${p.username}?`, 15000)
    return
  }
  if (S.mode === 'koru' && entity.username && entity.username === S.owner) {
    const attacker = bot.nearestEntity(e => (isHostile(e) || NEUTRAL.has(e.name)) && e.name !== 'creeper' &&
      e.position.distanceTo(entity.position) < 6)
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
    return
  }
  if (S.mode === 'is') return

  // Yerdeki eşyaları topla (gez / dur / devriye)
  if (tryPickupItems()) return
  if (S.mode === 'dur') return

  // Gezme / devriye
  const moving = bot.pathfinder.isMoving()
  if (moving && now - S.moveStarted > 20000) bot.pathfinder.setGoal(null) // takıldı
  if (!moving && now > S.nextWander) {
    const center = S.mode === 'devriye' && S.patrol ? S.patrol.center : bot.entity.position
    const r = S.mode === 'devriye' && S.patrol ? S.patrol.radius : config.wanderRadius
    const x = Math.floor(center.x + (Math.random() * 2 - 1) * r)
    const z = Math.floor(center.z + (Math.random() * 2 - 1) * r)
    bot.pathfinder.setGoal(new GoalNear(x, center.y, z, 2))
    S.moveStarted = now
    S.nextWander = now + 4000 + Math.random() * 6000
  }
  // Yakındaki oyuncuya bak
  if (!moving) {
    const p = bot.nearestEntity(e => e.type === 'player' && dist(e) < 8)
    if (p) bot.lookAt(p.position.offset(0, p.height, 0))
  }
}

function tryPickupItems () {
  if (S.itemTarget && bot.entities[S.itemTarget.id] && Date.now() - S.moveStarted < 10000) return true
  S.itemTarget = null
  const item = bot.nearestEntity(e => e.name === 'item' && dist(e) < 8 && Math.abs(e.position.y - bot.entity.position.y) < 3)
  if (!item) return false
  S.itemTarget = item
  S.moveStarted = Date.now()
  const p = item.position
  bot.pathfinder.setGoal(new GoalBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)))
  return true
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
    if (bot.food <= 6) sayOnce('hungry', 'Çok acıktım, bana biraz yemek atar mısınız?', 5 * 60000)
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

// ---------- Uyku ----------
function isNight () {
  const t = bot.time.timeOfDay
  return (t >= 12542 && t <= 23459) || bot.thunderState > 0
}

function sleepTick () {
  if (!bot.entity || bot.isSleeping || S.busy || S.target || S.fleeing) return
  if (S.mode === 'is' && S.job?.kind !== 'tarim') return // tarımda gece uyuyabilir
  if (!isNight() || Date.now() < S.nextSleepTry) return
  if (!String(bot.game.dimension).includes('overworld')) return // Nether'de yatak patlar!
  const bed = bot.findBlock({ matching: b => bot.isABed(b), maxDistance: 24 })
  if (!bed) return
  S.nextSleepTry = Date.now() + 30000
  S.busy = true
  ;(async () => {
    try {
      bot.pathfinder.setMovements(safeMoves)
      await gotoTimeout(new GoalLookAtBlock(bed.position, bot.world), 20000)
      await bot.sleep(bed)
      bot.chat('İyi geceler! Siz de yatın da gece çabuk geçsin.')
    } catch (e) {
      log('Uyuyamadım:', e.message)
      S.busy = false
      resume()
    }
  })()
}

// ---------- Eşya verme ----------
function isKeepItem (item) {
  return WEAPONS.includes(item.name) || item.name.endsWith('_pickaxe') || item.name.endsWith('_shovel') ||
    (bot.registry.foodsByName[item.name] && !BAD_FOOD.has(item.name))
}

async function giveItems (username, all) {
  const target = bot.players[username]?.entity
  if (!target) return bot.chat('Seni göremiyorum, yanıma gel.')
  const items = bot.inventory.items().filter(i => all || !isKeepItem(i))
  if (!items.length) return bot.chat('Verecek bir şeyim yok.')
  S.busy = true
  try {
    bot.pathfinder.setMovements(safeMoves)
    await gotoTimeout(new GoalFollow(target, 2), 15000)
    await bot.lookAt(target.position.offset(0, target.height, 0), true)
    for (const it of items) await bot.tossStack(it)
    bot.chat(`Al ${username}, ${items.length} çeşit eşya.`)
  } catch (e) {
    bot.chat('Sana ulaşamadım.')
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

function isNaturalLog (pos) {
  // Etrafında yaprak varsa gerçek ağaçtır, ev duvarı değildir
  return !!bot.findBlock({ point: pos, maxDistance: 5, matching: b => b.name.endsWith('_leaves') })
}

async function collectDrops (pos) {
  await wait(400)
  for (let i = 0; i < 4; i++) {
    const item = bot.nearestEntity(e => e.name === 'item' && e.position.distanceTo(pos) < 5)
    if (!item) return
    const p = item.position
    await gotoTimeout(new GoalBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z)), 6000).catch(() => {})
  }
}

async function runJob (kind, blockNames, count, label) {
  const ids = blockNames.map(n => bot.registry.blocksByName[n]?.id).filter(x => x != null)
  S.mode = 'is'
  S.target = null
  const job = { kind, count, done: 0 }
  S.job = job
  const failed = new Set()
  bot.chat(`Tamam, ${count} ${label} topluyorum.`)

  while (S.job === job && job.done < count) {
    if (S.target || S.fleeing || S.busy || S.eating || bot.isSleeping) { await wait(500); continue }
    const positions = bot.findBlocks({ matching: ids, maxDistance: 48, count: 60 })
    const pos = positions.find(p => !failed.has(p.toString()) && (kind !== 'odun' || isNaturalLog(p)))
    if (!pos) { bot.chat(`Etrafta başka ${label} bulamadım.`); break }
    try {
      bot.pathfinder.setMovements(digMoves)
      await gotoTimeout(new GoalLookAtBlock(pos, bot.world), 45000)
      if (S.job !== job) break
      const b = bot.blockAt(pos)
      if (!b || !ids.includes(b.type)) continue
      const tool = bot.pathfinder.bestHarvestTool(b)
      if (tool) await bot.equip(tool, 'hand')
      if (!b.canHarvest(bot.heldItem ? bot.heldItem.type : null)) {
        bot.chat(`Bunu kırmak için uygun kazmam yok. Bana daha iyi bir kazma verir misin?`)
        break
      }
      await bot.dig(b, true)
      job.done++
      await collectDrops(pos)
    } catch (e) {
      if (!S.target && !S.fleeing) failed.add(pos.toString())
    }
  }

  if (S.job === job) {
    bot.chat(`İş bitti! ${job.done} ${label} kırdım. Almak için "bot ver" yaz.`)
    S.job = null
    S.mode = 'gez'
  }
  bot.pathfinder.setMovements(safeMoves)
  resume()
}

// ---------- Tarım ----------
async function runFarm (center, radius) {
  S.mode = 'is'
  S.target = null
  const job = { kind: 'tarim', done: 0, planted: 0 }
  S.job = job
  const cropIds = Object.keys(CROPS).map(n => bot.registry.blocksByName[n]?.id).filter(x => x != null)
  const farmlandId = bot.registry.blocksByName.farmland.id
  const inArea = (p) => Math.abs(p.x - center.x) <= radius && Math.abs(p.z - center.z) <= radius && Math.abs(p.y - center.y) <= 4
  const failed = new Set()
  bot.chat(`Tamam, buranın ${radius} blok çevresindeki tarlaya bakıyorum. Durdurmak için "bot dur".`)
  let idleSaid = false

  while (S.job === job) {
    if (S.target || S.fleeing || S.busy || S.eating || bot.isSleeping) { await wait(500); continue }
    bot.pathfinder.setMovements(safeMoves)

    // 1) Olgun ekini biç
    const ripe = bot.findBlocks({ matching: cropIds, maxDistance: radius + 16, count: 200 })
      .filter(p => inArea(p) && !failed.has(p.toString()))
      .map(p => bot.blockAt(p))
      .find(b => b && CROPS[b.name] && b.getProperties().age >= CROPS[b.name].maxAge)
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
          .map(s => ({ s, c: bot.inventory.items().filter(i => i.name === s).reduce((a, i) => a + i.count, 0) }))
          .sort((a, b) => b.c - a.c)[0]
        if (!(await plantAt(empty, best.s))) failed.add(empty.toString())
      } catch (e) {
        if (!S.target && !S.fleeing) failed.add(empty.toString())
      }
      continue
    }

    // 3) Yapacak iş yok, ekinlerin büyümesini bekle
    if (!idleSaid) {
      bot.chat(`Tarla tamam (${job.done} biçtim, ${job.planted} ektim). Ekinlerin büyümesini bekliyorum.`)
      idleSaid = true
      failed.clear()
    }
    const p = bot.nearestEntity(e => e.type === 'player' && dist(e) < 8)
    if (p) bot.lookAt(p.position.offset(0, p.height, 0))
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

// ---------- Chat ----------
function onChat (username, message) {
  if (username === bot.username) return
  const msg = message.toLowerCase().trim()

  if (/\b(selam|merhaba|sa|slm)\b/.test(msg) && (msg.includes('bot') || msg.includes('claude'))) {
    return bot.chat(`Selam ${username}!`)
  }
  if (!msg.startsWith('bot ')) return
  const cmd = msg.slice(4).trim()
  const parts = cmd.split(/\s+/)
  const player = bot.players[username]?.entity

  const stopJob = () => { S.job = null; S.target = null }

  if (cmd === 'yardım' || cmd === 'yardim') {
    bot.chat('Hareket: bot gel | takip | gez | dur | nerdesin | zıpla')
    bot.chat('Koruma: bot koru (seni korur) | bot burayı koru [yarıçap] (devriye)')
    bot.chat('İş: bot odun kes [sayı] | bot demir bul [sayı] (kömür/bakır/altın/elmas/redstone/lapis/zümrüt)')
    bot.chat('Tarım: bot tarla [yarıçap] (buğday, havuç, patates, pancar biçer ve eker)')
    bot.chat('Diğer: bot ver | bot hepsini ver | bot envanter | bot saat | bot hava | bot espri')
  } else if (cmd === 'gel') {
    if (!player) return bot.chat('Seni göremiyorum, çok uzaktasın.')
    stopJob()
    S.mode = 'dur'
    bot.pathfinder.setMovements(safeMoves)
    bot.pathfinder.setGoal(new GoalNear(player.position.x, player.position.y, player.position.z, 1))
    bot.chat('Geliyorum!')
  } else if (cmd === 'takip' || cmd === 'takip et') {
    if (!player) return bot.chat('Seni göremiyorum, çok uzaktasın.')
    stopJob()
    S.mode = 'takip'
    S.owner = username
    resume()
    bot.chat(`Seni takip ediyorum ${username}.`)
  } else if (cmd === 'koru' || cmd === 'beni koru') {
    if (!player) return bot.chat('Seni göremiyorum, çok uzaktasın.')
    stopJob()
    S.mode = 'koru'
    S.owner = username
    resume()
    bot.chat(`Korumanım ${username}! Sana yaklaşan mobu keserim.`)
  } else if (parts[0] === 'burayı' || parts[0] === 'burayi') {
    // bot burayı koru [yarıçap]
    const r = Math.min(40, Math.max(5, parseInt(parts[2]) || 15))
    const center = (player || bot.entity).position.clone()
    stopJob()
    S.mode = 'devriye'
    S.patrol = { center, radius: r }
    resume()
    bot.chat(`Burayı koruyorum (${Math.round(center.x)} ${Math.round(center.z)}, ${r} blok). Mob giremez!`)
  } else if (cmd === 'gez') {
    stopJob()
    S.mode = 'gez'
    resume()
    bot.chat('Etrafı geziyorum.')
  } else if (cmd === 'dur') {
    stopJob()
    S.mode = 'dur'
    S.owner = null
    bot.pathfinder.setGoal(null)
    bot.chat('Durdum.')
  } else if (cmd === 'nerdesin' || cmd === 'neredesin') {
    const p = bot.entity.position
    bot.chat(`Buradayım: ${Math.round(p.x)} ${Math.round(p.y)} ${Math.round(p.z)}`)
  } else if (cmd === 'zıpla' || cmd === 'zipla') {
    bot.setControlState('jump', true)
    setTimeout(() => bot.setControlState('jump', false), 500)
  } else if (cmd === 'ver') {
    giveItems(username, false)
  } else if (cmd === 'hepsini ver') {
    giveItems(username, true)
  } else if (cmd === 'envanter') {
    bot.chat(inventoryText().slice(0, 250))
  } else if (cmd === 'saat') {
    const t = bot.time.timeOfDay
    const h = (Math.floor(t / 1000) + 6) % 24
    const m = Math.floor((t % 1000) * 60 / 1000)
    bot.chat(`Oyunda saat ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}${isNight() ? ', gece oldu, dikkat!' : '.'}`)
  } else if (cmd === 'hava') {
    if (bot.thunderState > 0) bot.chat('Fırtına var! Dışarı çıkmayın, gök gürültüsü korkunç.')
    else if (bot.isRaining) bot.chat('Yağmur yağıyor. Şemsiye yok, ama en azından tarlalar sulanıyor.')
    else bot.chat('Hava açık, güzel bir gün!')
  } else if (cmd === 'espri' || cmd === 'şaka' || cmd === 'saka') {
    bot.chat(pick(JOKES))
  } else if (parts[0] === 'tarla' || parts[0] === 'tarım' || parts[0] === 'tarim') {
    // bot tarla [yarıçap]
    const r = Math.min(30, Math.max(3, parseInt(parts[1]) || 10))
    const center = (player || bot.entity).position.floored()
    stopJob()
    runFarm(center, r)
  } else if (parts[0] === 'odun') {
    // bot odun kes [sayı]
    const n = Math.min(64, parseInt(parts[2]) || 10)
    stopJob()
    const logs = bot.registry.blocksArray.filter(b => b.name.endsWith('_log') && !b.name.startsWith('stripped_')).map(b => b.name)
    runJob('odun', logs, n, 'odun')
  } else if (parts[1] === 'bul' || parts[1] === 'kaz') {
    // bot demir bul [sayı]
    const key = ORE_ALIASES[parts[0]]
    if (!key) return bot.chat('Hangi maden? kömür, demir, bakır, altın, elmas, redstone, lapis, zümrüt')
    if (!bot.inventory.items().some(i => i.name.endsWith('_pickaxe'))) return bot.chat('Kazmam yok! Önce bana bir kazma ver.')
    const n = Math.min(64, parseInt(parts[2]) || 8)
    stopJob()
    runJob('maden', ORES[key], n, parts[0])
  }
}

// ---------- Ölüm mesajları ve rastgele espri ----------
function onSystemMessage (message) {
  if (!bot.entity) return
  const name = Object.keys(bot.players).find(n => n !== bot.username && message.startsWith(n + ' '))
  if (!name) return
  if (!DEATH_WORDS.some(w => message.includes(w))) return
  setTimeout(() => bot.chat(pick(ROASTS).replace('{n}', name)), 1500 + Math.random() * 1500)
}

let nextJoke = Date.now() + (15 + Math.random() * 10) * 60000
function randomJoke () {
  if (Date.now() < nextJoke) return
  nextJoke = Date.now() + (15 + Math.random() * 10) * 60000
  const others = Object.keys(bot.players).filter(n => n !== bot.username)
  if (others.length) bot.chat(pick(JOKES))
}

createBot()
