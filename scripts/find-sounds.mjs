/*
 * Finds candidates for every sound on /dev/ambiance, through Freesound's official API:
 *
 *   node --env-file=.env.local scripts/find-sounds.mjs        (FREESOUND_KEY=... in .env.local)
 *
 * ONLY=people,glitch searches just those and leaves the other lists as they are.
 *
 * Only sounds that are free to use (Creative Commons 0), that people really downloaded and rated, and whose
 * title says they are the thing. Best first: stars weighed by how many voted, times the size of the audience.
 * Writes src/components/dev/sound-candidates.json. The page plays Freesound's previews; nothing is downloaded.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const KEY = process.env.FREESOUND_KEY;
const API = process.env.FREESOUND_API ?? "https://freesound.org/apiv2/search/";
const OUT = process.env.OUT ?? new URL("../src/components/dev/sound-candidates.json", import.meta.url);
const KEEP = 60, PER_PERSON = 5;
const MIN = { downloads: 100, votes: 3, stars: 3.5 };

/**
 * What each is searched as, how long it may be (s), what its title must and must not say, and what fits best
 * (goes first). The "not" lists come from reading what was found: the best-rated "alarm" was a chicken.
 */
const WANTED = {
  office: { q: ["office", "office ambience", "room tone", "quiet office", "air conditioner"], len: [8, 700], best: /office/i,
    must: /office.*(amb|tone|room|quiet|empty|loop|hall|less)|(amb|tone|quiet|empty|busy).*office|^office[ _-]?ambi|room ?tone|air.?con|ventilat|\bac\b|a\/c|computer room/i,
    not: /chair|printer|door|horror|scar|creep|voice|cough|toilet|bath|kitchen|cocina|train|car\b|bus\b|plane|ship|hospital|drill|vacuum|broken|rattl|loud|drip|alien|sci.?fi|space|rain|coin|stapl|elevator|cricket|bar\b|neighbo|wind\b|outside|exterior|cave|mosque|basement|fridge|buzz|ballast|warehouse|siren|trailer|noisy|rumble|static|traffic_|tv studio|doctor|post office|box office|police|church|night|dental|compressor|workshop|recorder|classroom|high school|bedroom|hotel|brazil|industrial/i },
  people: { q: ["office ambience", "busy office", "office typing", "open office", "office people", "call center"], len: [15, 240], best: /ambien|busy|typing/i,
    must: /office|call.?cent/i,
    not: /officer|empty|room ?tone|door|bell|bath|hallway|air.?con|no people|machine|chair|drill|construct|horror|scream|fan\b|post office|box office|church|police|night|toilet|kitchen|coffee|elevator|printer|music|storm|rain|quiet|\bfax/i },
  music: { q: ["lofi", "lofi loop", "chill", "relaxing music loop", "calm loop", "chillout"], len: [8, 300], best: /lo.?fi|chill/i,
    must: /lo.?fi|chill|relax|calm|mellow|lounge/i,
    not: /drum|kick|snare|hat\b|crackle|horror|dark|scar|vocal|voice|bass ?line|perc|break|rain|water|sea\b|beach|noise|fx\b|riser|one.?shot|trap|heartbeat|action|forest|jungle|birds?\b|fire|wind|waves|static|rustl|scream|cricket|opera|light fixture|stream|nature|techno|steampunk|vocoder|texture|rock|chime|dance|field record/i },
  step: { q: ["footsteps carpet", "footsteps indoor", "footsteps shoes", "footstep", "footsteps walking"], len: [0.05, 45], best: /carpet|soft|quiet|office|hall|corridor/i,
    must: /foot ?_?-?step|steps\b|walk/i,
    not: /snow|gravel|grass|leaves|leaf|mud|water|puddle|stair|ladder|horse|monster|giant|robot|mech|zombie|horror|scar|creep|heel|sand|forest|woodland|dirt|metal|crowd|group|people|stone|ice|wet|creak|bush|swamp|dog|animal|dinosaur|spur|alien|music|door|sque|slipper|flip|bare|sock|child|kid|neighbo|street|road|asphalt|outdoor|jump|running|run\b|funny|8.?bit|away|marble|hollow|female|auditorium/i },
  chair: { q: ["office chair", "chair creak", "chair squeak", "chair sit", "swivel chair", "desk chair"], len: [0.1, 40], best: /office|swivel|desk|computer|sit/i,
    must: /chair|sit(ting)? (down|on)/i,
    not: /wheel ?chair|rocking|fall|throw|smash|break|crash|electric|drag|scrap|ambien|metal|hit|drop|folding|lawn|dentist|kick|moan|table|wood|couch|sofa|leather|armchair|jump|whale|bird|slid|friction|sofa|walking|against|piano|bench|square|pushing|move a|skid|dusty/i },
  key: { q: ["keypad", "button beep", "ui click", "button click", "short beep"], len: [0.02, 3], best: /key ?pad|button|key ?press/i,
    must: /key ?pad|beep|button|dtmf|\bui\b|interface|click/i,
    not: /censor|outtake|car\b|toyota|truck|heart|hospital|ekg|ecg|microwave|alarm|morse|error|den(y|ied)|fail|negative|sonar|robot|bomb|smoke|watch|camera|bus\b|elevator|horn|flatline|bird|wrong|warning|scanner|store|cashier|airplane|seat|walkie|roger|news|answering|back ?up|modem|hour|1000|2000|frame|808|countdown|three|jingle|ringtone|\btv\b|iphone|mouse|pen\b|lighter|gun|weapon|light|lamp|seatbelt|tongue|finger|ruler|weird|swoosh|whoosh|achiev|happy|dock|boing|glid|\bac\b|long|music|stapler|lock|snap|hood|wet|wooden|correct|approval|on\/off|tic toc/i },
  right: { q: ["correct", "success", "confirmation", "ding", "access granted"], len: [0.05, 3], best: /\bcorrect|success|confirm|grant/i,
    must: /\bcorrect|success|confirm|positive|\bding|grant|accept|complete|achiev|notif|approve/i,
    not: /incorrect|wrong|error|fail|fanfare|trumpet|voice|cheer|crowd|applause|door|kid|yay|bright|toaster|typewriter|microwave|elevator|ding.?_?dong|din-ding|thats|that's|treasure|jingle|level up|oven|bicycle|bike|hotel|reception|remix|magic|ausgang|game ?show|loud/i },
  wrong: { q: ["wrong answer", "error", "access denied", "buzzer", "incorrect"], len: [0.05, 2.6], best: /wrong|den(y|ied)|incorrect|error/i,
    must: /wrong|error|den(y|ied)|buzzer|incorrect|negative|fail|invalid|reject/i,
    not: /voice|scream|fart|trombone|trumpet|razor|door|intercom|electric|light|engine|crowd|alarm|car\b|wash|drum|factory|correct (\/|and|&)|sport|loud|long|glitch|basket|game ?show|apartment|laugh|guitar/i },
  lock: { q: ["unlock", "door lock", "lock click", "deadbolt", "electronic lock"], len: [0.05, 5], best: /electr|digital|unlock|dead ?bolt|strong|keypad|card/i,
    must: /lock\b|unlock|latch|dead ?bolt|\bbolt/i,
    not: /clock|block|flock|gun|rifle|pistol|weapon|glock|reload|knock|car\b|car_|auto |trunk|toyota|vehicle|crossbow|lightning|thunder|locker|air ?lock|voice|slam|bike|suitcase|tick|phone|smarphone|achiev|bathroom|struggl|rattl|plastic|handle|chest|angry|squeak|closes|locking (the )?door|lock (a|the) door|get out|front|screen|open and close|removal|level|new item|apartment buzzer|oven|cardoor|close, modern|inserting|insert key|elevator|box|closing/i },
  open: { q: ["vault door", "metal door open", "sliding door open", "sci-fi door", "heavy door open", "bank vault"], len: [0.3, 12], best: /vault|\bsafe\b|heavy|sci.?_?fi|large|big|mechan|hydraul|pressur/i,
    must: /vault|\bsafe\b|door|gate\b|hatch/i,
    not: /car\b|knock|bell|fridge|refriger|microwave|cabinet|cupboard|closet|wardrobe|slam|toilet|wood|creak|squeak|horror|scar|creep|dungeon|garage|van\b|truck|bus\b|train|voice|shower|screen door|house|bath|kitchen|oven|locker|ambien|dish|washing|kick|handle|dorm|church|sony|gun|dog|shed|grave|boiler|closing|close\b.*(hall|step)|door.?_?close|, close|noisy|cell|forced|keys|step out|impacted|lock - |balcony|patio|glass|bedroom|room door|knob|plastic|elevator|medium distance|\blift\b/i },
  alarm: { q: ["alarm", "security alarm", "sci-fi alarm", "warning alarm", "alert"], len: [0.3, 25], best: /security|sci.?_?fi|spaceship|emergency|intruder|burglar/i,
    must: /alarm|siren|alert|warning|intruder/i,
    not: /clock|car\b|caralarm|police|ambul|truck|voice|watch|tornado|air.?raid|nuclear|wake|phone|bird|chicken|pup|dog|bark|morning|smoke|fire|microwave|horror|creep|bedside|speak|train|crossing|reverse|metal gear|music|acme|driving|apartment|dub|\beas\b|sews|standard|radio|among|buttons|military|aircraft|extreme|fatal|chime|sweet|cat\b|crow|squirrel|loud|distant|street|city|seatbelt|notification|machinery|\bhit\b|sweep/i },
  camera: { q: ["tv static", "radio static", "glitch", "static noise", "vhs", "tv channel"], len: [0.05, 8], best: /\btv\b|static|channel|vhs/i,
    must: /static|glitch|channel|vhs|\btv\b|\bcrt\b|interference/i,
    not: /voice|music|horror|scar|creep|drum|bass|beat|kick|snare|loop|vinyl|electricity|shock|weapon|laser|monster|scream|remote control|commerc|car\b|phone|gsm|casette|cassette|insert|eject|furby|explosion|impact|microwave|backroom|microphone|startup|alien|walkie|swoop|hum\b|weird|odd|traffic|random|aux|scratch|beep|tape cover|satellite|screwed|squeaky|crush/i },
  glitch: { q: ["glitch", "digital glitch", "glitch error", "data glitch", "computer glitch", "glitch transition"], len: [0.2, 3], best: /digital|computer|corrupt|data|sfx|vhs/i,
    must: /glitch|corrupt|databend/i,
    not: /drum|snare|kick|hat\b|beat|bass|music|loop|furby|scream|horror|voice|vocal|explosion|impact|synth|chord|melod|dub|\bpad\b|bell|laugh|animal|bird|water/i },
};

if (!KEY) {
  console.error("FREESOUND_KEY is missing. Get a free key at https://freesound.org/apiv2/apply and put FREESOUND_KEY=... in .env.local");
  process.exit(1);
}

async function search(query, [min, max]) {
  const params = new URLSearchParams({
    query, page_size: "150", sort: "downloads_desc",
    filter: `license:"Creative Commons 0" duration:[${min} TO ${max}] num_downloads:[${MIN.downloads} TO *] num_ratings:[${MIN.votes} TO *] avg_rating:[${MIN.stars} TO *]`,
    fields: "id,name,username,duration,num_downloads,avg_rating,num_ratings,previews",
  });
  const r = await fetch(`${API}?${params}`, { headers: { Authorization: `Token ${KEY}` }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`"${query}": ${r.status} ${(await r.text()).slice(0, 200)}`);
  return (await r.json()).results;
}

/** few votes pull towards an ordinary 3.6; ten times the downloads counts as one step up */
const score = (s, best) => ((s.avg_rating * s.num_ratings + 3.6 * 8) / (s.num_ratings + 8)) * Math.log10(s.num_downloads) * (best.test(s.name) ? 1.25 : 1);

const ONLY = process.env.ONLY?.split(",");
if (ONLY) for (const n of Object.keys(WANTED)) if (!ONLY.includes(n)) delete WANTED[n];
// one search per query, 4 at a time; the API allows 60 a minute, so with more than that they start 1.1 s apart
const jobs = Object.entries(WANTED).flatMap(([name, w]) => w.q.map(q => ({ name, q, len: w.len })));
const found = Object.fromEntries(Object.keys(WANTED).map(n => [n, new Map()]));
const apart = jobs.length > 55 ? 1100 : 0;
let failed = 0, slot = Date.now();
// RAW=file: keep the answers there, and the next time read them from it (to work on the words without asking again)
const RAW = process.env.RAW, kept = RAW && existsSync(RAW) ? JSON.parse(readFileSync(RAW, "utf8")) : null;
if (kept) for (const n of Object.keys(found)) for (const s of kept[n] ?? []) found[n].set(s.id, s);
else await Promise.all(Array.from({ length: 4 }, async () => {
  for (let j; (j = jobs.shift());) {
    await new Promise(r => setTimeout(r, (slot = Math.max(slot + apart, Date.now())) - Date.now()));
    try { for (const s of await search(j.q, j.len)) found[j.name].set(s.id, s); }
    catch (e) { failed++; console.error(e.message); }
  }
}));

if (RAW && !kept && !failed) writeFileSync(RAW, JSON.stringify(Object.fromEntries(Object.entries(found).map(([n, m]) => [n, [...m.values()]]))));

const sounds = ONLY && existsSync(OUT) ? JSON.parse(readFileSync(OUT, "utf8")) : {};
for (const [name, w] of Object.entries(WANTED)) {
  const people = new Map(), titles = new Set(), list = [];
  for (const s of [...found[name].values()]
    .filter(s => s.avg_rating >= MIN.stars && w.must.test(s.name) && !w.not.test(s.name))      // (the API's own stars filter lets some through)
    .sort((a, b) => score(b, w.best) - score(a, w.best))) {
    const n = people.get(s.username) ?? 0, title = s.name.toLowerCase().replace(/\.(wav|mp3|aiff?|flac|ogg)$/, "").replace(/[\W\d_]+/g, " ").trim();
    if (n >= PER_PERSON || titles.has(s.username + title)) continue;      // one person's twelve takes of the same thing are one choice
    people.set(s.username, n + 1);
    titles.add(s.username + title);
    list.push({ id: String(s.id), name: s.name, by: s.username, seconds: +s.duration.toFixed(1), downloads: s.num_downloads, stars: +s.avg_rating.toFixed(1), votes: s.num_ratings, url: s.previews["preview-hq-mp3"] });
    if (list.length === KEEP) break;
  }
  sounds[name] = list;
  console.log(name.padEnd(7), String(list.length).padStart(3), "of", found[name].size, list.length < 50 ? "  < 50" : "");
}
if (failed && !Object.values(sounds).some(l => l.length)) process.exit(1);        // keep what an earlier run found
writeFileSync(OUT, JSON.stringify(sounds, null, 1) + "\n");
console.log(failed ? `${failed} searches failed; the rest is written` : "written");
