import type { MtProviderId } from "@/lib/ai/mt/types";

export interface LanguageOption {
  code: string; // canonical BCP-47 code (e.g. 'en', 'en-GB', 'ms', 'id', 'zh-CN', 'zh-TW', 'yue', 'pt-BR', 'ar')
  name: string; // English display name (e.g. 'Malay', 'Cantonese', 'Chinese (Simplified)')
  nativeName: string; // Native script name (e.g. 'Bahasa Melayu', '粵語', '简体中文')
  aliases?: string[]; // extra search keywords (e.g. ['bahasa', 'malaysian'], ['mandarin'], ['farsi'], ['filipino'])
  rtl?: boolean; // true for Arabic, Hebrew, Persian, Urdu, Pashto, Kurdish (Sorani), Uyghur, Sindhi, Yiddish, Divehi
  googleCode?: string;
  azureCode?: string;
  deepLSource?: string;
  deepLTarget?: string;
  myMemoryCode?: string;
  libreCode?: string;
  chromeCode?: string;
  mtSupport?: Partial<Record<MtProviderId, boolean>>;
}

interface RawLangSeed {
  code: string;
  name: string;
  nativeName: string;
  aliases?: string[];
  rtl?: boolean;
  googleCode?: string;
  azureCode?: string;
  deepLSource?: string;
  deepLTarget?: string;
  myMemoryCode?: string;
  libreCode?: string;
  chromeCode?: string;
  mtSupport?: Partial<Record<MtProviderId, boolean>>;
}

const LIBRE_SUPPORTED = new Set<string>([
  "en",
  "en-US",
  "en-GB",
  "ar",
  "az",
  "bg",
  "bn",
  "ca",
  "cs",
  "da",
  "de",
  "el",
  "eo",
  "es",
  "es-419",
  "et",
  "eu",
  "fa",
  "fi",
  "fr",
  "ga",
  "gl",
  "he",
  "hi",
  "hu",
  "id",
  "it",
  "ja",
  "ko",
  "ky",
  "lt",
  "lv",
  "ms",
  "nb",
  "nl",
  "pl",
  "pt",
  "pt-BR",
  "pt-PT",
  "ro",
  "ru",
  "sk",
  "sl",
  "sq",
  "sr-Latn",
  "sr-Cyrl",
  "sv",
  "th",
  "tl",
  "tr",
  "uk",
  "ur",
  "vi",
  "zh-CN",
  "zh-TW",
]);

const CHROME_SUPPORTED = new Set<string>([
  "en",
  "en-US",
  "en-GB",
  "es",
  "es-419",
  "ja",
  "zh-CN",
  "zh-TW",
  "fr",
  "de",
  "it",
  "pt",
  "pt-BR",
  "pt-PT",
  "ko",
  "ru",
  "nl",
  "pl",
  "tr",
  "ar",
  "hi",
  "vi",
  "th",
  "id",
  "ms",
  "uk",
  "sv",
  "da",
  "fi",
  "nb",
  "cs",
  "ro",
  "hu",
  "el",
  "he",
  "bn",
  "ta",
  "tl",
  "bg",
  "hr",
  "sk",
  "sl",
  "lt",
  "lv",
  "et",
]);

const RAW_LANGUAGE_SEEDS: readonly RawLangSeed[] = [
  // =========================================================================
  // Southeast & East Asia
  // =========================================================================
  {
    code: "ms",
    name: "Malay",
    nativeName: "Bahasa Melayu",
    aliases: ["bahasa", "malaysian", "melayu", "bm"],
    googleCode: "ms",
    azureCode: "ms",
    myMemoryCode: "ms",
    libreCode: "ms",
    chromeCode: "ms",
  },
  {
    code: "id",
    name: "Indonesian",
    nativeName: "Bahasa Indonesia",
    aliases: ["bahasa", "indo"],
    googleCode: "id",
    azureCode: "id",
    deepLSource: "ID",
    deepLTarget: "ID",
    myMemoryCode: "id",
    libreCode: "id",
    chromeCode: "id",
  },
  {
    code: "jv",
    name: "Javanese",
    nativeName: "Basa Jawa",
    aliases: ["jawa"],
    googleCode: "jw",
    azureCode: "jv",
    myMemoryCode: "jv",
  },
  {
    code: "su",
    name: "Sundanese",
    nativeName: "Basa Sunda",
    aliases: ["sunda"],
    googleCode: "su",
    myMemoryCode: "su",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "tl",
    name: "Tagalog / Filipino",
    nativeName: "Tagalog / Filipino",
    aliases: ["filipino", "tagalog", "fil", "pilipino"],
    googleCode: "tl",
    azureCode: "fil",
    myMemoryCode: "tl",
    libreCode: "tl",
    chromeCode: "fil",
  },
  {
    code: "ceb",
    name: "Cebuano",
    nativeName: "Sinugboanon",
    aliases: ["bisaya", "visayan"],
    googleCode: "ceb",
    myMemoryCode: "ceb",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "zh-CN",
    name: "Chinese (Simplified)",
    nativeName: "简体中文",
    aliases: ["mandarin", "chinese", "hans", "zh", "prc", "putonghua"],
    googleCode: "zh-CN",
    azureCode: "zh-Hans",
    deepLSource: "ZH",
    deepLTarget: "ZH-HANS",
    myMemoryCode: "zh-CN",
    libreCode: "zh",
    chromeCode: "zh",
  },
  {
    code: "zh-TW",
    name: "Chinese (Traditional)",
    nativeName: "繁體中文",
    aliases: ["mandarin", "chinese", "hant", "taiwan", "hong kong"],
    googleCode: "zh-TW",
    azureCode: "zh-Hant",
    deepLSource: "ZH",
    deepLTarget: "ZH-HANT",
    myMemoryCode: "zh-TW",
    libreCode: "zt",
    chromeCode: "zh-Hant",
  },
  {
    code: "yue",
    name: "Cantonese",
    nativeName: "粵語",
    aliases: ["guangdonghua", "hong kong", "canto", "zh-hk"],
    googleCode: "yue",
    azureCode: "yue",
    myMemoryCode: "zh-HK",
  },
  {
    code: "ja",
    name: "Japanese",
    nativeName: "日本語",
    aliases: ["nihongo", "jp", "jpn"],
    googleCode: "ja",
    azureCode: "ja",
    deepLSource: "JA",
    deepLTarget: "JA",
    myMemoryCode: "ja",
    libreCode: "ja",
    chromeCode: "ja",
  },
  {
    code: "ko",
    name: "Korean",
    nativeName: "한국어",
    aliases: ["hangul", "hangugeo", "kr", "kor"],
    googleCode: "ko",
    azureCode: "ko",
    deepLSource: "KO",
    deepLTarget: "KO",
    myMemoryCode: "ko",
    libreCode: "ko",
    chromeCode: "ko",
  },
  {
    code: "th",
    name: "Thai",
    nativeName: "ไทย",
    aliases: ["siam", "phasa thai"],
    googleCode: "th",
    azureCode: "th",
    deepLSource: "TH",
    deepLTarget: "TH",
    myMemoryCode: "th",
    libreCode: "th",
    chromeCode: "th",
  },
  {
    code: "vi",
    name: "Vietnamese",
    nativeName: "Tiếng Việt",
    aliases: ["viet", "vn"],
    googleCode: "vi",
    azureCode: "vi",
    deepLSource: "VI",
    deepLTarget: "VI",
    myMemoryCode: "vi",
    libreCode: "vi",
    chromeCode: "vi",
  },
  {
    code: "km",
    name: "Khmer",
    nativeName: "ភាសាខ្មែរ",
    aliases: ["cambodian"],
    googleCode: "km",
    azureCode: "km",
    myMemoryCode: "km",
  },
  {
    code: "lo",
    name: "Lao",
    nativeName: "ລາວ",
    aliases: ["laotian"],
    googleCode: "lo",
    azureCode: "lo",
    myMemoryCode: "lo",
  },
  {
    code: "my",
    name: "Burmese",
    nativeName: "မြန်မာစာ",
    aliases: ["myanmar"],
    googleCode: "my",
    azureCode: "my",
    myMemoryCode: "my",
  },
  {
    code: "mn",
    name: "Mongolian",
    nativeName: "Монгол",
    aliases: ["mongol"],
    googleCode: "mn",
    azureCode: "mn-Cyrl",
    myMemoryCode: "mn",
  },
  {
    code: "hmn",
    name: "Hmong",
    nativeName: "Hmoob",
    aliases: ["miao"],
    googleCode: "hmn",
    azureCode: "mww",
    myMemoryCode: "hmn",
  },
  {
    code: "tet",
    name: "Tetum",
    nativeName: "Tetun",
    aliases: ["timor", "east timor", "timor-leste"],
    googleCode: "tet",
    myMemoryCode: "tet",
    mtSupport: { "microsoft-translator": false },
  },

  // =========================================================================
  // South Asia
  // =========================================================================
  {
    code: "hi",
    name: "Hindi",
    nativeName: "हिन्दी",
    aliases: ["hindustani", "india"],
    googleCode: "hi",
    azureCode: "hi",
    myMemoryCode: "hi",
    libreCode: "hi",
    chromeCode: "hi",
  },
  {
    code: "ur",
    name: "Urdu",
    nativeName: "اردو",
    aliases: ["pakistan", "nastaliq"],
    rtl: true,
    googleCode: "ur",
    azureCode: "ur",
    myMemoryCode: "ur",
    libreCode: "ur",
  },
  {
    code: "bn",
    name: "Bengali",
    nativeName: "বাংলা",
    aliases: ["bangla", "bangladesh"],
    googleCode: "bn",
    azureCode: "bn",
    myMemoryCode: "bn",
    libreCode: "bn",
    chromeCode: "bn",
  },
  {
    code: "ta",
    name: "Tamil",
    nativeName: "தமிழ்",
    aliases: ["thamizh"],
    googleCode: "ta",
    azureCode: "ta",
    myMemoryCode: "ta",
    chromeCode: "ta",
  },
  {
    code: "te",
    name: "Telugu",
    nativeName: "తెలుగు",
    googleCode: "te",
    azureCode: "te",
    myMemoryCode: "te",
  },
  {
    code: "mr",
    name: "Marathi",
    nativeName: "मराठी",
    googleCode: "mr",
    azureCode: "mr",
    myMemoryCode: "mr",
  },
  {
    code: "gu",
    name: "Gujarati",
    nativeName: "ગુજરાતી",
    googleCode: "gu",
    azureCode: "gu",
    myMemoryCode: "gu",
  },
  {
    code: "pa",
    name: "Punjabi",
    nativeName: "ਪੰਜਾਬੀ",
    aliases: ["panjabi", "gurmukhi"],
    googleCode: "pa",
    azureCode: "pa",
    myMemoryCode: "pa",
  },
  {
    code: "ml",
    name: "Malayalam",
    nativeName: "മലയാളം",
    googleCode: "ml",
    azureCode: "ml",
    myMemoryCode: "ml",
  },
  {
    code: "kn",
    name: "Kannada",
    nativeName: "ಕನ್ನಡ",
    googleCode: "kn",
    azureCode: "kn",
    myMemoryCode: "kn",
  },
  {
    code: "or",
    name: "Odia",
    nativeName: "ଓଡ଼ିଆ",
    aliases: ["oriya"],
    googleCode: "or",
    azureCode: "or",
    myMemoryCode: "or",
  },
  {
    code: "as",
    name: "Assamese",
    nativeName: "অসমীয়া",
    googleCode: "as",
    azureCode: "as",
    myMemoryCode: "as",
  },
  {
    code: "ne",
    name: "Nepali",
    nativeName: "नेपाली",
    aliases: ["nepalese"],
    googleCode: "ne",
    azureCode: "ne",
    myMemoryCode: "ne",
  },
  {
    code: "si",
    name: "Sinhala",
    nativeName: "සිංහල",
    aliases: ["sinhalese", "sri lanka"],
    googleCode: "si",
    azureCode: "si",
    myMemoryCode: "si",
  },
  {
    code: "sd",
    name: "Sindhi",
    nativeName: "سنڌي",
    rtl: true,
    googleCode: "sd",
    azureCode: "sd",
    myMemoryCode: "sd",
  },
  {
    code: "mai",
    name: "Maithili",
    nativeName: "मैथिली",
    googleCode: "mai",
    azureCode: "mai",
    myMemoryCode: "mai",
  },
  {
    code: "sa",
    name: "Sanskrit",
    nativeName: "संस्कृतम्",
    googleCode: "sa",
    myMemoryCode: "sa",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "dv",
    name: "Divehi",
    nativeName: "ދިވެހި",
    aliases: ["dhivehi", "maldivian"],
    rtl: true,
    googleCode: "dv",
    azureCode: "dv",
    myMemoryCode: "dv",
  },

  // =========================================================================
  // Middle East & Central Asia
  // =========================================================================
  {
    code: "ar",
    name: "Arabic",
    nativeName: "العربية",
    aliases: ["arab", "msa", "fusha"],
    rtl: true,
    googleCode: "ar",
    azureCode: "ar",
    deepLSource: "AR",
    deepLTarget: "AR",
    myMemoryCode: "ar",
    libreCode: "ar",
    chromeCode: "ar",
  },
  {
    code: "he",
    name: "Hebrew",
    nativeName: "עברית",
    aliases: ["ivrit", "iw"],
    rtl: true,
    googleCode: "he",
    azureCode: "he",
    deepLSource: "HE",
    deepLTarget: "HE",
    myMemoryCode: "he",
    libreCode: "he",
    chromeCode: "he",
  },
  {
    code: "fa",
    name: "Persian / Farsi",
    nativeName: "فارسی",
    aliases: ["farsi", "persian", "iranian", "dari"],
    rtl: true,
    googleCode: "fa",
    azureCode: "fa",
    myMemoryCode: "fa",
    libreCode: "fa",
  },
  {
    code: "tr",
    name: "Turkish",
    nativeName: "Türkçe",
    aliases: ["turkiye", "turk"],
    googleCode: "tr",
    azureCode: "tr",
    deepLSource: "TR",
    deepLTarget: "TR",
    myMemoryCode: "tr",
    libreCode: "tr",
    chromeCode: "tr",
  },
  {
    code: "az",
    name: "Azerbaijani",
    nativeName: "Azərbaycan dili",
    aliases: ["azeri"],
    googleCode: "az",
    azureCode: "az",
    myMemoryCode: "az",
    libreCode: "az",
  },
  {
    code: "ku",
    name: "Kurdish (Kurmanji)",
    nativeName: "Kurmancî",
    aliases: ["kurdish", "kurmanji"],
    googleCode: "ku",
    azureCode: "kmr",
    myMemoryCode: "ku",
  },
  {
    code: "ckb",
    name: "Kurdish (Sorani)",
    nativeName: "سۆرانی",
    aliases: ["kurdish", "sorani", "central kurdish"],
    rtl: true,
    googleCode: "ckb",
    azureCode: "ku",
    myMemoryCode: "ckb",
  },
  {
    code: "ps",
    name: "Pashto",
    nativeName: "پښتو",
    aliases: ["pushto", "afghan"],
    rtl: true,
    googleCode: "ps",
    azureCode: "ps",
    myMemoryCode: "ps",
  },
  {
    code: "ug",
    name: "Uyghur",
    nativeName: "ئۇيغۇرچە",
    aliases: ["uighur"],
    rtl: true,
    googleCode: "ug",
    azureCode: "ug",
    myMemoryCode: "ug",
  },
  {
    code: "yi",
    name: "Yiddish",
    nativeName: "ייִדיש",
    rtl: true,
    googleCode: "yi",
    myMemoryCode: "yi",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "ka",
    name: "Georgian",
    nativeName: "ქართული",
    aliases: ["kartuli"],
    googleCode: "ka",
    azureCode: "ka",
    myMemoryCode: "ka",
  },
  {
    code: "hy",
    name: "Armenian",
    nativeName: "Հայերեն",
    aliases: ["hayeren"],
    googleCode: "hy",
    azureCode: "hy",
    myMemoryCode: "hy",
  },
  {
    code: "kk",
    name: "Kazakh",
    nativeName: "Қазақ тілі",
    googleCode: "kk",
    azureCode: "kk",
    myMemoryCode: "kk",
  },
  {
    code: "uz",
    name: "Uzbek",
    nativeName: "Oʻzbekcha",
    googleCode: "uz",
    azureCode: "uz",
    myMemoryCode: "uz",
  },
  {
    code: "ky",
    name: "Kyrgyz",
    nativeName: "Кыргызча",
    aliases: ["kirghiz"],
    googleCode: "ky",
    azureCode: "ky",
    myMemoryCode: "ky",
    libreCode: "ky",
  },
  {
    code: "tg",
    name: "Tajik",
    nativeName: "Тоҷикӣ",
    googleCode: "tg",
    myMemoryCode: "tg",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "tk",
    name: "Turkmen",
    nativeName: "Türkmençe",
    googleCode: "tk",
    azureCode: "tk",
    myMemoryCode: "tk",
  },

  // =========================================================================
  // Europe
  // =========================================================================
  {
    code: "en",
    name: "English",
    nativeName: "English",
    aliases: ["eng"],
    googleCode: "en",
    azureCode: "en",
    deepLSource: "EN",
    deepLTarget: "EN-US",
    myMemoryCode: "en",
    libreCode: "en",
    chromeCode: "en",
  },
  {
    code: "en-US",
    name: "English (US)",
    nativeName: "English (United States)",
    aliases: ["american english", "usa"],
    googleCode: "en",
    azureCode: "en",
    deepLSource: "EN",
    deepLTarget: "EN-US",
    myMemoryCode: "en-US",
    libreCode: "en",
    chromeCode: "en",
  },
  {
    code: "en-GB",
    name: "English (UK)",
    nativeName: "English (United Kingdom)",
    aliases: ["british english", "uk"],
    googleCode: "en",
    azureCode: "en",
    deepLSource: "EN",
    deepLTarget: "EN-GB",
    myMemoryCode: "en-GB",
    libreCode: "en",
    chromeCode: "en",
  },
  {
    code: "es",
    name: "Spanish",
    nativeName: "Español",
    aliases: ["castilian", "castellano", "esp"],
    googleCode: "es",
    azureCode: "es",
    deepLSource: "ES",
    deepLTarget: "ES",
    myMemoryCode: "es",
    libreCode: "es",
    chromeCode: "es",
  },
  {
    code: "es-419",
    name: "Spanish (Latin America)",
    nativeName: "Español (Latinoamérica)",
    aliases: ["latam", "mexican spanish", "espanol"],
    googleCode: "es",
    azureCode: "es",
    deepLSource: "ES",
    deepLTarget: "ES-419",
    myMemoryCode: "es-MX",
    libreCode: "es",
    chromeCode: "es",
  },
  {
    code: "fr",
    name: "French",
    nativeName: "Français",
    aliases: ["francais", "fra"],
    googleCode: "fr",
    azureCode: "fr",
    deepLSource: "FR",
    deepLTarget: "FR",
    myMemoryCode: "fr",
    libreCode: "fr",
    chromeCode: "fr",
  },
  {
    code: "de",
    name: "German",
    nativeName: "Deutsch",
    aliases: ["deutsch", "ger", "deu"],
    googleCode: "de",
    azureCode: "de",
    deepLSource: "DE",
    deepLTarget: "DE",
    myMemoryCode: "de",
    libreCode: "de",
    chromeCode: "de",
  },
  {
    code: "it",
    name: "Italian",
    nativeName: "Italiano",
    aliases: ["ita"],
    googleCode: "it",
    azureCode: "it",
    deepLSource: "IT",
    deepLTarget: "IT",
    myMemoryCode: "it",
    libreCode: "it",
    chromeCode: "it",
  },
  {
    code: "pt",
    name: "Portuguese",
    nativeName: "Português",
    aliases: ["portugues", "por"],
    googleCode: "pt",
    azureCode: "pt",
    deepLSource: "PT",
    deepLTarget: "PT-BR",
    myMemoryCode: "pt",
    libreCode: "pt",
    chromeCode: "pt",
  },
  {
    code: "pt-BR",
    name: "Portuguese (Brazil)",
    nativeName: "Português (Brasil)",
    aliases: ["brazilian portuguese", "brasil"],
    googleCode: "pt",
    azureCode: "pt",
    deepLSource: "PT",
    deepLTarget: "PT-BR",
    myMemoryCode: "pt-BR",
    libreCode: "pt",
    chromeCode: "pt",
  },
  {
    code: "pt-PT",
    name: "Portuguese (Portugal)",
    nativeName: "Português (Portugal)",
    aliases: ["european portuguese", "portugal"],
    googleCode: "pt",
    azureCode: "pt-pt",
    deepLSource: "PT",
    deepLTarget: "PT-PT",
    myMemoryCode: "pt-PT",
    libreCode: "pt",
    chromeCode: "pt",
  },
  {
    code: "nl",
    name: "Dutch",
    nativeName: "Nederlands",
    aliases: ["flemish", "holland"],
    googleCode: "nl",
    azureCode: "nl",
    deepLSource: "NL",
    deepLTarget: "NL",
    myMemoryCode: "nl",
    libreCode: "nl",
    chromeCode: "nl",
  },
  {
    code: "ru",
    name: "Russian",
    nativeName: "Русский",
    aliases: ["rus"],
    googleCode: "ru",
    azureCode: "ru",
    deepLSource: "RU",
    deepLTarget: "RU",
    myMemoryCode: "ru",
    libreCode: "ru",
    chromeCode: "ru",
  },
  {
    code: "uk",
    name: "Ukrainian",
    nativeName: "Українська",
    aliases: ["ukr"],
    googleCode: "uk",
    azureCode: "uk",
    deepLSource: "UK",
    deepLTarget: "UK",
    myMemoryCode: "uk",
    libreCode: "uk",
    chromeCode: "uk",
  },
  {
    code: "pl",
    name: "Polish",
    nativeName: "Polski",
    aliases: ["pol"],
    googleCode: "pl",
    azureCode: "pl",
    deepLSource: "PL",
    deepLTarget: "PL",
    myMemoryCode: "pl",
    libreCode: "pl",
    chromeCode: "pl",
  },
  {
    code: "cs",
    name: "Czech",
    nativeName: "Čeština",
    aliases: ["cesky"],
    googleCode: "cs",
    azureCode: "cs",
    deepLSource: "CS",
    deepLTarget: "CS",
    myMemoryCode: "cs",
    libreCode: "cs",
    chromeCode: "cs",
  },
  {
    code: "sk",
    name: "Slovak",
    nativeName: "Slovenčina",
    googleCode: "sk",
    azureCode: "sk",
    deepLSource: "SK",
    deepLTarget: "SK",
    myMemoryCode: "sk",
    libreCode: "sk",
    chromeCode: "sk",
  },
  {
    code: "hu",
    name: "Hungarian",
    nativeName: "Magyar",
    aliases: ["magyar"],
    googleCode: "hu",
    azureCode: "hu",
    deepLSource: "HU",
    deepLTarget: "HU",
    myMemoryCode: "hu",
    libreCode: "hu",
    chromeCode: "hu",
  },
  {
    code: "ro",
    name: "Romanian",
    nativeName: "Română",
    aliases: ["moldovan"],
    googleCode: "ro",
    azureCode: "ro",
    deepLSource: "RO",
    deepLTarget: "RO",
    myMemoryCode: "ro",
    libreCode: "ro",
    chromeCode: "ro",
  },
  {
    code: "bg",
    name: "Bulgarian",
    nativeName: "Български",
    googleCode: "bg",
    azureCode: "bg",
    deepLSource: "BG",
    deepLTarget: "BG",
    myMemoryCode: "bg",
    libreCode: "bg",
    chromeCode: "bg",
  },
  {
    code: "el",
    name: "Greek",
    nativeName: "Ελληνικά",
    aliases: ["hellenic"],
    googleCode: "el",
    azureCode: "el",
    deepLSource: "EL",
    deepLTarget: "EL",
    myMemoryCode: "el",
    libreCode: "el",
    chromeCode: "el",
  },
  {
    code: "sv",
    name: "Swedish",
    nativeName: "Svenska",
    googleCode: "sv",
    azureCode: "sv",
    deepLSource: "SV",
    deepLTarget: "SV",
    myMemoryCode: "sv",
    libreCode: "sv",
    chromeCode: "sv",
  },
  {
    code: "nb",
    name: "Norwegian Bokmål",
    nativeName: "Norsk bokmål",
    aliases: ["norwegian", "norsk", "no"],
    googleCode: "no",
    azureCode: "nb",
    deepLSource: "NB",
    deepLTarget: "NB",
    myMemoryCode: "nb",
    libreCode: "nb",
    chromeCode: "nb",
  },
  {
    code: "da",
    name: "Danish",
    nativeName: "Dansk",
    googleCode: "da",
    azureCode: "da",
    deepLSource: "DA",
    deepLTarget: "DA",
    myMemoryCode: "da",
    libreCode: "da",
    chromeCode: "da",
  },
  {
    code: "fi",
    name: "Finnish",
    nativeName: "Suomi",
    googleCode: "fi",
    azureCode: "fi",
    deepLSource: "FI",
    deepLTarget: "FI",
    myMemoryCode: "fi",
    libreCode: "fi",
    chromeCode: "fi",
  },
  {
    code: "is",
    name: "Icelandic",
    nativeName: "Íslenska",
    googleCode: "is",
    azureCode: "is",
    myMemoryCode: "is",
  },
  {
    code: "et",
    name: "Estonian",
    nativeName: "Eesti",
    googleCode: "et",
    azureCode: "et",
    deepLSource: "ET",
    deepLTarget: "ET",
    myMemoryCode: "et",
    libreCode: "et",
    chromeCode: "et",
  },
  {
    code: "lv",
    name: "Latvian",
    nativeName: "Latviešu",
    googleCode: "lv",
    azureCode: "lv",
    deepLSource: "LV",
    deepLTarget: "LV",
    myMemoryCode: "lv",
    libreCode: "lv",
    chromeCode: "lv",
  },
  {
    code: "lt",
    name: "Lithuanian",
    nativeName: "Lietuvių",
    googleCode: "lt",
    azureCode: "lt",
    deepLSource: "LT",
    deepLTarget: "LT",
    myMemoryCode: "lt",
    libreCode: "lt",
    chromeCode: "lt",
  },
  {
    code: "hr",
    name: "Croatian",
    nativeName: "Hrvatski",
    googleCode: "hr",
    azureCode: "hr",
    myMemoryCode: "hr",
    chromeCode: "hr",
  },
  {
    code: "sr-Latn",
    name: "Serbian (Latin)",
    nativeName: "Srpski (latinica)",
    aliases: ["serbian", "sr"],
    googleCode: "sr",
    azureCode: "sr-Latn",
    myMemoryCode: "sr",
    libreCode: "sr",
  },
  {
    code: "sr-Cyrl",
    name: "Serbian (Cyrillic)",
    nativeName: "Српски (ћирилица)",
    aliases: ["serbian", "sr"],
    googleCode: "sr",
    azureCode: "sr-Cyrl",
    myMemoryCode: "sr",
    libreCode: "sr",
  },
  {
    code: "sl",
    name: "Slovenian",
    nativeName: "Slovenščina",
    aliases: ["slovene"],
    googleCode: "sl",
    azureCode: "sl",
    deepLSource: "SL",
    deepLTarget: "SL",
    myMemoryCode: "sl",
    libreCode: "sl",
    chromeCode: "sl",
  },
  {
    code: "bs",
    name: "Bosnian",
    nativeName: "Bosanski",
    googleCode: "bs",
    azureCode: "bs",
    myMemoryCode: "bs",
  },
  {
    code: "mk",
    name: "Macedonian",
    nativeName: "Македонски",
    googleCode: "mk",
    azureCode: "mk",
    myMemoryCode: "mk",
  },
  {
    code: "sq",
    name: "Albanian",
    nativeName: "Shqip",
    googleCode: "sq",
    azureCode: "sq",
    myMemoryCode: "sq",
    libreCode: "sq",
  },
  {
    code: "be",
    name: "Belarusian",
    nativeName: "Беларуская",
    googleCode: "be",
    myMemoryCode: "be",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "ca",
    name: "Catalan",
    nativeName: "Català",
    aliases: ["valencian"],
    googleCode: "ca",
    azureCode: "ca",
    myMemoryCode: "ca",
    libreCode: "ca",
  },
  {
    code: "eu",
    name: "Basque",
    nativeName: "Euskara",
    googleCode: "eu",
    azureCode: "eu",
    myMemoryCode: "eu",
    libreCode: "eu",
  },
  {
    code: "gl",
    name: "Galician",
    nativeName: "Galego",
    googleCode: "gl",
    azureCode: "gl",
    myMemoryCode: "gl",
    libreCode: "gl",
  },
  {
    code: "cy",
    name: "Welsh",
    nativeName: "Cymraeg",
    googleCode: "cy",
    azureCode: "cy",
    myMemoryCode: "cy",
  },
  {
    code: "ga",
    name: "Irish",
    nativeName: "Gaeilge",
    aliases: ["gaelic"],
    googleCode: "ga",
    azureCode: "ga",
    myMemoryCode: "ga",
    libreCode: "ga",
  },
  {
    code: "gd",
    name: "Scottish Gaelic",
    nativeName: "Gàidhlig",
    aliases: ["gaelic", "scots"],
    googleCode: "gd",
    myMemoryCode: "gd",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "mt",
    name: "Maltese",
    nativeName: "Malti",
    googleCode: "mt",
    azureCode: "mt",
    myMemoryCode: "mt",
  },
  {
    code: "lb",
    name: "Luxembourgish",
    nativeName: "Lëtzebuergesch",
    googleCode: "lb",
    myMemoryCode: "lb",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "fy",
    name: "Frisian",
    nativeName: "Frysk",
    aliases: ["west frisian"],
    googleCode: "fy",
    myMemoryCode: "fy",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "co",
    name: "Corsican",
    nativeName: "Corsu",
    googleCode: "co",
    myMemoryCode: "co",
    mtSupport: { "microsoft-translator": false },
  },

  // =========================================================================
  // Africa, Americas & Classical
  // =========================================================================
  {
    code: "sw",
    name: "Swahili",
    nativeName: "Kiswahili",
    aliases: ["kiswahili"],
    googleCode: "sw",
    azureCode: "sw",
    myMemoryCode: "sw",
  },
  {
    code: "af",
    name: "Afrikaans",
    nativeName: "Afrikaans",
    googleCode: "af",
    azureCode: "af",
    myMemoryCode: "af",
  },
  {
    code: "am",
    name: "Amharic",
    nativeName: "አማርኛ",
    aliases: ["ethiopian"],
    googleCode: "am",
    azureCode: "am",
    myMemoryCode: "am",
  },
  {
    code: "ha",
    name: "Hausa",
    nativeName: "Hausa",
    googleCode: "ha",
    azureCode: "ha",
    myMemoryCode: "ha",
  },
  {
    code: "yo",
    name: "Yoruba",
    nativeName: "Yorùbá",
    googleCode: "yo",
    azureCode: "yo",
    myMemoryCode: "yo",
  },
  {
    code: "ig",
    name: "Igbo",
    nativeName: "Asụsụ Igbo",
    googleCode: "ig",
    azureCode: "ig",
    myMemoryCode: "ig",
  },
  {
    code: "zu",
    name: "Zulu",
    nativeName: "isiZulu",
    googleCode: "zu",
    azureCode: "zu",
    myMemoryCode: "zu",
  },
  {
    code: "xh",
    name: "Xhosa",
    nativeName: "isiXhosa",
    googleCode: "xh",
    azureCode: "xh",
    myMemoryCode: "xh",
  },
  {
    code: "so",
    name: "Somali",
    nativeName: "Soomaali",
    googleCode: "so",
    azureCode: "so",
    myMemoryCode: "so",
  },
  {
    code: "rw",
    name: "Kinyarwanda",
    nativeName: "Ikinyarwanda",
    aliases: ["rwandan"],
    googleCode: "rw",
    azureCode: "rw",
    myMemoryCode: "rw",
  },
  {
    code: "sn",
    name: "Shona",
    nativeName: "chiShona",
    googleCode: "sn",
    azureCode: "sn",
    myMemoryCode: "sn",
  },
  {
    code: "ny",
    name: "Chichewa",
    nativeName: "Chichewa",
    aliases: ["nyanja", "chewa"],
    googleCode: "ny",
    azureCode: "nya",
    myMemoryCode: "ny",
  },
  {
    code: "mg",
    name: "Malagasy",
    nativeName: "Malagasy",
    googleCode: "mg",
    azureCode: "mg",
    myMemoryCode: "mg",
  },
  {
    code: "ln",
    name: "Lingala",
    nativeName: "Lingála",
    googleCode: "ln",
    azureCode: "ln",
    myMemoryCode: "ln",
  },
  {
    code: "om",
    name: "Oromo",
    nativeName: "Afaan Oromoo",
    googleCode: "om",
    myMemoryCode: "om",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "ti",
    name: "Tigrinya",
    nativeName: "ትግርኛ",
    googleCode: "ti",
    azureCode: "ti",
    myMemoryCode: "ti",
  },
  {
    code: "ak",
    name: "Twi",
    nativeName: "Twi",
    aliases: ["akan", "ghanaian"],
    googleCode: "ak",
    myMemoryCode: "ak",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "ht",
    name: "Haitian Creole",
    nativeName: "Kreyòl Ayisyen",
    aliases: ["kreyol", "haiti"],
    googleCode: "ht",
    azureCode: "ht",
    myMemoryCode: "ht",
  },
  {
    code: "qu",
    name: "Quechua",
    nativeName: "Runasimi",
    googleCode: "qu",
    azureCode: "quz",
    myMemoryCode: "qu",
  },
  {
    code: "gn",
    name: "Guarani",
    nativeName: "Avañe'ẽ",
    googleCode: "gn",
    myMemoryCode: "gn",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "haw",
    name: "Hawaiian",
    nativeName: "ʻŌlelo Hawaiʻi",
    googleCode: "haw",
    myMemoryCode: "haw",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "mi",
    name: "Maori",
    nativeName: "Te Reo Māori",
    aliases: ["māori"],
    googleCode: "mi",
    azureCode: "mi",
    myMemoryCode: "mi",
  },
  {
    code: "sm",
    name: "Samoan",
    nativeName: "Gagana Samoa",
    googleCode: "sm",
    azureCode: "sm",
    myMemoryCode: "sm",
  },
  {
    code: "la",
    name: "Latin",
    nativeName: "Latina",
    googleCode: "la",
    myMemoryCode: "la",
    mtSupport: { "microsoft-translator": false },
  },
  {
    code: "eo",
    name: "Esperanto",
    nativeName: "Esperanto",
    googleCode: "eo",
    myMemoryCode: "eo",
    libreCode: "eo",
    mtSupport: { "microsoft-translator": false },
  },
];

export const LANGUAGE_CATALOG: readonly LanguageOption[] =
  RAW_LANGUAGE_SEEDS.map((seed) => {
    const baseIso = seed.code.split(/[-_]/)[0].toLowerCase();
    return {
      ...seed,
      googleCode: seed.googleCode ?? baseIso,
      myMemoryCode: seed.myMemoryCode ?? seed.code,
      ...(LIBRE_SUPPORTED.has(seed.code)
        ? { libreCode: seed.libreCode ?? baseIso }
        : {}),
      ...(CHROME_SUPPORTED.has(seed.code)
        ? { chromeCode: seed.chromeCode ?? baseIso }
        : {}),
    };
  });

const BY_CODE_LOWER = new Map<string, LanguageOption>(
  LANGUAGE_CATALOG.map((lang) => [lang.code.toLowerCase(), lang])
);

/**
 * Look up a canonical language strictly by its BCP-47 code (case-insensitive).
 */
export function findLanguageByCode(code: string): LanguageOption | undefined {
  const cleaned = code.trim().toLowerCase();
  if (!cleaned) return undefined;
  return BY_CODE_LOWER.get(cleaned);
}

/**
 * Look up a language by canonical code, English display name, native name,
 * alias, or provider-specific code (used for backward compatibility with legacy saved names).
 */
export function findLanguageByCodeOrName(
  codeOrName: string
): LanguageOption | undefined {
  const cleaned = codeOrName.trim().toLowerCase();
  if (!cleaned) return undefined;

  const exactCode = BY_CODE_LOWER.get(cleaned);
  if (exactCode) return exactCode;

  return LANGUAGE_CATALOG.find(
    (lang) =>
      lang.name.toLowerCase() === cleaned ||
      lang.nativeName.toLowerCase() === cleaned ||
      lang.azureCode?.toLowerCase() === cleaned ||
      lang.googleCode?.toLowerCase() === cleaned ||
      lang.deepLTarget?.toLowerCase() === cleaned ||
      lang.aliases?.some((a) => a.toLowerCase() === cleaned)
  );
}

/**
 * Returns true when `value` is non-empty, not `'auto'`, and not a canonical catalog code.
 */
export function isCustomLanguageValue(value: string): boolean {
  const cleaned = value.trim();
  if (!cleaned) return false;
  if (cleaned.toLowerCase() === "auto") return false;
  return !findLanguageByCode(cleaned);
}

/**
 * Format a language code or custom free-text dialect for LLM prompts.
 * - Catalog entries -> `"Malay (Bahasa Melayu)"`, `"Cantonese (粵語)"`
 * - Same English & native name -> `"English"`
 * - Custom free-text dialect -> trimmed verbatim string (e.g. `"Colloquial Malaysian Malay"`)
 */
export function resolveLanguagePromptName(codeOrCustom: string): string {
  const trimmed = codeOrCustom.trim();
  if (!trimmed) return "";
  if (trimmed.toLowerCase() === "auto") return "auto-detected source language";

  const matched =
    findLanguageByCode(trimmed) ??
    LANGUAGE_CATALOG.find(
      (l) => l.name.toLowerCase() === trimmed.toLowerCase()
    );

  if (!matched) {
    return trimmed;
  }

  if (matched.nativeName.toLowerCase() === matched.name.toLowerCase()) {
    return matched.name;
  }
  return `${matched.name} (${matched.nativeName})`;
}

/**
 * Fast case-insensitive search matching `code`, `name`, `nativeName`, and `aliases`,
 * prioritizing exact code/name matches, then prefix matches, then substring matches.
 */
export function searchLanguages(
  query: string,
  list: readonly LanguageOption[] = LANGUAGE_CATALOG
): LanguageOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...list];

  const scored: Array<{ lang: LanguageOption; score: number; idx: number }> = [];

  for (let idx = 0; idx < list.length; idx += 1) {
    const lang = list[idx];
    const codeLower = lang.code.toLowerCase();
    const nameLower = lang.name.toLowerCase();
    const nativeLower = lang.nativeName.toLowerCase();
    const aliases = (lang.aliases ?? []).map((a) => a.toLowerCase());

    let score = 0;
    if (codeLower === q) {
      score = 100;
    } else if (nameLower === q || nativeLower === q) {
      score = 95;
    } else if (aliases.includes(q)) {
      score = 90;
    } else if (codeLower.startsWith(q)) {
      score = 80;
    } else if (nameLower.startsWith(q) || nativeLower.startsWith(q)) {
      score = 70;
    } else if (aliases.some((a) => a.startsWith(q))) {
      score = 60;
    } else if (nameLower.includes(q) || nativeLower.includes(q)) {
      score = 45;
    } else if (codeLower.includes(q)) {
      score = 40;
    } else if (aliases.some((a) => a.includes(q))) {
      score = 35;
    }

    if (score > 0) {
      scored.push({ lang, score, idx });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
  return scored.map((entry) => entry.lang);
}

/**
 * Returns whether an MT provider realistically supports the given language code.
 * Custom free-text dialects always return `false` for MT engines.
 */
export function isLanguageSupportedByMtProvider(
  code: string,
  provider: MtProviderId,
  role: "source" | "target" = "target"
): boolean {
  const cleaned = code.trim();
  if (!cleaned) return false;
  if (cleaned.toLowerCase() === "auto") {
    return (
      role === "source" &&
      provider !== "mymemory" &&
      provider !== "chrome-builtin"
    );
  }

  const matched =
    findLanguageByCode(cleaned) ??
    LANGUAGE_CATALOG.find(
      (l) => l.name.toLowerCase() === cleaned.toLowerCase()
    );
  if (!matched) {
    return false;
  }

  const explicit = matched.mtSupport?.[provider];
  if (explicit !== undefined) {
    return explicit;
  }

  switch (provider) {
    case "deepl":
      return role === "source"
        ? Boolean(matched.deepLSource)
        : Boolean(matched.deepLTarget);
    case "microsoft-translator":
      return Boolean(matched.azureCode);
    case "google-translate":
      return Boolean(matched.googleCode);
    case "mymemory":
      return Boolean(matched.myMemoryCode);
    case "libretranslate":
      return Boolean(matched.libreCode);
    case "chrome-builtin":
      return Boolean(matched.chromeCode);
    default:
      return false;
  }
}

/**
 * Accurately map a canonical language code (or display name) to a provider-specific code.
 */
export function mapLanguageForMtProvider(
  code: string,
  provider: MtProviderId,
  role: "source" | "target" = "target"
): string {
  const cleaned = code.trim();
  if (!cleaned || cleaned.toLowerCase() === "auto") {
    return "auto";
  }

  const matched = findLanguageByCodeOrName(cleaned);

  switch (provider) {
    case "deepl": {
      if (role === "source") {
        if (matched?.deepLSource) return matched.deepLSource;
        return cleaned.split(/[-_]/)[0].toUpperCase();
      }
      if (matched?.deepLTarget) return matched.deepLTarget;
      const upper = cleaned.toUpperCase();
      if (upper === "EN" || upper === "EN-US") return "EN-US";
      if (upper === "EN-GB") return "EN-GB";
      if (upper === "PT" || upper === "PT-BR") return "PT-BR";
      if (upper === "PT-PT") return "PT-PT";
      if (upper === "ZH" || upper === "ZH-CN" || upper === "ZH-HANS") {
        return "ZH-HANS";
      }
      if (upper === "ZH-TW" || upper === "ZH-HANT") return "ZH-HANT";
      return upper;
    }
    case "microsoft-translator":
      return matched?.azureCode ?? cleaned;
    case "google-translate": {
      if (matched?.googleCode) return matched.googleCode;
      if (cleaned.toLowerCase() === "iw") return "he";
      return cleaned.split(/[-_]/)[0].toLowerCase();
    }
    case "mymemory":
      return matched?.myMemoryCode ?? cleaned;
    case "libretranslate":
      return matched?.libreCode ?? cleaned.split(/[-_]/)[0].toLowerCase();
    case "chrome-builtin":
      return matched?.chromeCode ?? cleaned.split(/[-_]/)[0].toLowerCase();
    default:
      return cleaned;
  }
}
