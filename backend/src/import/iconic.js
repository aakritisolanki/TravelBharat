/**
 * Iconic-destination reference list, used as a test oracle.
 *
 * WHAT THIS IS
 * A hand-written list of destinations that are unambiguously well known in each
 * state and union territory. It is NOT catalogue data and is never imported —
 * no coordinates, no descriptions, no images. It exists solely so that
 * `npm run validate:iconic` can ask one question of every pipeline run:
 *
 *   "Did the pipeline find the things any Indian traveller could name?"
 *
 * WHY IT MATTERS
 * A missing iconic site is never interesting on its own — it is a symptom. When
 * Meenakshi, the Shore Temple and Srirangam all vanished from Tamil Nadu at
 * once, the cause was not a bad temple filter but a SPARQL `LIMIT` that counted
 * rows instead of entities and silently truncated every large region. Twelve
 * missing temples pointed at one query bug. That is what this list is for:
 * detecting systematic blind spots in taxonomy, queries, exclusions or
 * deduplication.
 *
 * HOW TO RESPOND TO A FAILURE
 * Fix the mechanism, not the entry. Adding a hard-coded record for a missing
 * site would silence the alarm while leaving the fault in place — and the fault
 * is virtually never confined to the one site that happened to be listed here.
 *
 * Matching is by case-insensitive substring against the candidate name, with
 * alternatives separated by `|`, because Wikidata's labels vary in
 * transliteration ("Brihadisvara" / "Brihadeeswarar") and in whether the word
 * "Temple" or "Fort" is part of the label.
 */

export const ICONIC_BY_REGION = {
  'Andhra Pradesh': ['Tirumala|Venkateswara', 'Lepakshi', 'Araku', 'Undavalli'],
  'Arunachal Pradesh': ['Tawang', 'Ziro', 'Namdapha', 'Sela'],
  Assam: ['Kaziranga', 'Kamakhya', 'Majuli', 'Manas'],
  Bihar: ['Mahabodhi|Bodh Gaya', 'Nalanda', 'Rajgir', 'Vikramshila'],
  Chhattisgarh: ['Chitrakoot|Chitrakote', 'Bhoramdeo', 'Sirpur', 'Kanger'],
  Goa: ['Basilica of Bom Jesus|Bom Jesus', 'Calangute', 'Dudhsagar', 'Aguada'],
  Gujarat: ['Somnath', 'Rani ki vav|Rani ki Vav', 'Gir', 'Dwarka', 'Modhera|Sun Temple'],
  Haryana: ['Kurukshetra', 'Sultanpur', 'Pinjore', 'Brahma Sarovar'],
  'Himachal Pradesh': ['Shimla', 'Manali', 'Rohtang', 'Key Monastery|Kye', 'Dharamshala'],
  Jharkhand: ['Betla', 'Hundru', 'Deoghar|Baidyanath', 'Netarhat'],
  Karnataka: ['Hampi|Virupaksha', 'Mysore Palace|Mysuru Palace', 'Badami', 'Gol Gumbaz', 'Jog Falls'],
  Kerala: ['Padmanabhaswamy', 'Munnar', 'Periyar', 'Alappuzha|Alleppey', 'Bekal'],
  'Madhya Pradesh': ['Khajuraho', 'Sanchi', 'Bandhavgarh', 'Bhimbetka', 'Gwalior Fort|Gwalior'],
  Maharashtra: ['Ajanta', 'Ellora', 'Gateway of India', 'Elephanta', 'Shaniwar'],
  Manipur: ['Loktak', 'Kangla', 'Keibul'],
  Meghalaya: ['Cherrapunji|Sohra', 'Mawlynnong', 'Nohkalikai', 'Living root|Umshiang'],
  Mizoram: ['Aizawl', 'Phawngpui', 'Vantawng'],
  Nagaland: ['Kohima', 'Dzukou', 'Khonoma'],
  Odisha: ['Konark', 'Jagannath', 'Chilika', 'Udayagiri', 'Lingaraja|Lingaraj'],
  Punjab: ['Harmandir Sahib|Golden Temple', 'Jallianwala', 'Wagah|Attari', 'Anandpur'],
  Rajasthan: ['Amber Fort|Amer Fort', 'Hawa Mahal', 'Mehrangarh', 'Ranthambore', 'Jaisalmer Fort'],
  Sikkim: ['Rumtek', 'Nathu La|Nathula', 'Gurudongmar', 'Khangchendzonga|Kanchenjunga'],
  'Tamil Nadu': [
    'Meenakshi',
    'Brihadis|Brihadees|Brihadeeswara',
    'Shore Temple',
    'Ranganathaswamy',
    'Nataraja|Chidambaram',
    'Ooty|Udhagamandalam',
  ],
  Telangana: ['Charminar', 'Golconda|Golkonda', 'Ramappa', 'Warangal Fort|Thousand Pillar'],
  Tripura: ['Ujjayanta', 'Neermahal', 'Unakoti'],
  'Uttar Pradesh': ['Taj Mahal', 'Fatehpur Sikri', 'Kashi Vishwanath', 'Sarnath', 'Agra Fort'],
  Uttarakhand: ['Kedarnath', 'Badrinath', 'Valley of Flowers', 'Jim Corbett|Corbett', 'Rishikesh'],
  'West Bengal': ['Victoria Memorial', 'Sundarbans', 'Darjeeling', 'Howrah Bridge', 'Dakshineswar'],

  // ------------------------------------------------------------ Union Territories
  'Andaman and Nicobar Islands': ['Cellular Jail', 'Radhanagar', 'Ross Island|Netaji Subhas'],
  Chandigarh: ['Rock Garden', 'Sukhna', 'Capitol Complex'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Diu Fort', 'Vanganga|Jampore', 'St. Paul'],
  // Keyed exactly as Wikidata labels the region. An earlier version of this
  // file said "Delhi", which matched nothing and reported all five of the
  // capital's landmarks as missing.
  'National Capital Territory of Delhi': [
    'Qutb|Qutub',
    'India Gate',
    'Red Fort|Lal Qila',
    'Humayun',
    'Lotus Temple',
  ],
  'Jammu and Kashmir': ['Dal Lake|Dal', 'Vaishno Devi', 'Gulmarg', 'Shalimar Bagh|Shalimar'],
  Ladakh: ['Pangong', 'Hemis', 'Nubra|Diskit', 'Thiksey|Thikse'],
  Lakshadweep: ['Agatti', 'Bangaram', 'Minicoy', 'Kavaratti'],
  Puducherry: ['Auroville', 'Promenade|Rock Beach', 'Aurobindo'],
};

/**
 * Entries that are CITIES OR TOWNS, not individual destinations.
 *
 * The catalogue's hierarchy is India → State → City → Destination, so
 * Rishikesh, Dharamshala, Cherrapunji and Kurukshetra belong at the city layer.
 * The destination pipeline rejects them on purpose — that is the settlement
 * exclusion doing its job, not a miss — and importing a whole city as a single
 * "destination" would corrupt the hierarchy.
 *
 * They stay in the list rather than being quietly deleted, because their
 * absence still needs accounting for: they are the checklist for the city layer,
 * which the discovery pipeline does not yet populate. `validate:iconic` reports
 * them separately instead of counting them as failures.
 */
export const CITY_LEVEL = new Set([
  'Ziro',
  'Rajgir',
  'Dharamshala',
  'Shimla',
  'Manali',
  'Netarhat',
  'Cherrapunji|Sohra',
  'Mawlynnong',
  'Khonoma',
  'Kohima',
  'Aizawl',
  'Darjeeling',
  'Ooty|Udhagamandalam',
  'Rishikesh',
  'Kurukshetra',
  'Pinjore',
  'Deoghar|Baidyanath',
  'Munnar',
  'Alappuzha|Alleppey',
  'Attari',
  'Anandpur',
  'Sirpur',
  'Araku',
  'Tawang',
  'Kavaratti',
]);

/**
 * Cause categories for a missing entry.
 *
 * The brief asks that every miss be attributed rather than patched, so the
 * validator classifies each one into the cause that would have to be fixed.
 */
export const MissCause = {
  QUERY: 'query issue — the entity was never discovered',
  SOURCE: 'source gap — the entity lacks coordinates, an image or an English article',
  TAXONOMY: 'taxonomy gap — the class is not recognised as a destination',
  EXCLUSION: 'exclusion rule — actively rejected as a settlement or excluded type',
  SIGNIFICANCE: 'significance gate — scored below its category threshold',
  DEDUPE: 'duplicate handling — collapsed into another record',
  METADATA: 'insufficient source metadata — no usable name',
  UNKNOWN: 'unattributed — needs manual investigation',
};

/** Total entries, so the validator can report a rate rather than a raw count. */
export const ICONIC_COUNT = Object.values(ICONIC_BY_REGION).reduce((n, l) => n + l.length, 0);

/** True when a candidate name satisfies an iconic pattern. */
export function matchesIconic(pattern, name) {
  if (!name) return false;
  return pattern
    .split('|')
    .some((alt) => name.toLowerCase().includes(alt.trim().toLowerCase()));
}
