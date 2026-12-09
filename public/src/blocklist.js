// Words kept off the public leaderboard. Matched as substrings of the normalised name
// (lowercase, leetspeak undone, spaces and punctuation removed), so "S H 1 T" is caught.
// Substring matching blocks the odd innocent name (e.g. "Scunthorpe"); that's the accepted
// trade-off for a public board linked from a portfolio. Short stems that hide inside common words
// ("cum" in cucumber, "arse" in Arsenal, "rape" in grape) are left out; see test/names.test.js.

export const BLOCKED = [
  // profanity
  "fuck", "fuk", "fck", "shit", "sh1t", "bitch", "biatch", "cunt", "twat", "wank", "bollock",
  "dickhead", "pussy", "penis", "vagina", "boob", "tits", "titty", "dildo", "porn", "pr0n",
  "jizz", "spunk", "asshole", "bastard", "slut", "whore", "skank", "milf", "pedophile", "paedophile", "nonce", "incest", "horny", "nude",
  "naked", "blowjob", "handjob", "orgasm", "erection", "boner", "bukkake", "hentai",
  // slurs and hate
  "nigg", "nigga", "niga", "negro", "chink", "gook", "wetback", "kike",
  "raghead", "towelhead", "beaner", "gypsy", "tranny", "faggot", "retard",
  "spaz", "hitler", "kkk", "jihad", "genocide", "holocaust",
  // self-harm and violence
  "killyourself", "suicide", "terrorist",
];

// Short or ambiguous words that hide inside ordinary names ("Pakistan", "Lucky Star", "Sheila",
// "Nazir", "Therapist", "Torpedo"): blocked only as a whole word of the name.
export const BLOCKED_WORDS = ["kys", "paki", "pakis", "nazi", "nazis", "heil", "pedo", "paedo", "rapist", "isis", "fag", "fags"];

// Names nobody may take: the owner and anything that looks official.
export const RESERVED = ["jbbru", "admin", "administrator", "moderator", "mod", "huss", "official", "system"];

// The owner's handle can't appear anywhere in a name ("jbbru fan", "real jbbru", "J B B R U").
export const RESERVED_ANYWHERE = ["jbbru"];
