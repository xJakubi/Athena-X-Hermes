/**
 * The words people use for settings, in English and German. Every known word stands for a concept ("letters" and
 * "Schrift" are both `text`), a direction ("stop" is `off`), or both ("bigger" is `more` of `size`).
 */

export type Push = 'less' | 'more' | 'off' | 'on'

export interface Meaning {
  means: readonly string[]
  push?: Push
}

const split = (words: string): string[] => words.split(' ').filter(Boolean)

/** Direction, the concepts a word stands for, and the words. A word that names two concepts counts as both. */
const TABLE: readonly (readonly [push: '' | Push, concepts: string, words: string])[] = [
  [
    'more',
    'size',
    'bigger larger big large huge enlarge magnify grosser groesser gross groessere grossere vergrossern vergroessern vergrossere'
  ],
  ['less', 'size', 'smaller small tiny shrink kleiner klein kleinere verkleinern verkleinere'],
  ['more', 'volume', 'louder loud lauter laut'],
  ['less', 'volume', 'quieter softer leiser leise'],
  ['more', 'width', 'wider broader wide breiter breit'],
  ['less', 'width', 'narrower narrow schmaler schmal'],
  [
    'more',
    '',
    'more increase raise higher up stronger mehr erhohen erhohe erhoehen hoher hoeher hoch rauf starker staerker'
  ],
  ['less', '', 'less decrease reduce lower down fewer weaker weniger verringern reduzieren niedriger runter'],
  ['off', 'sound', 'mute muted silence silent quiet noisy shutup stumm stummschalten lautlos'],
  ['on', 'sound', 'unmute'],
  [
    'on',
    '',
    'on enable enabled activate play start show shows display unhide allow restore back aktivieren aktiviere einschalten anschalten starte starten zeig zeige zeigen anzeigen einblenden erlaube erlauben'
  ],
  [
    'off',
    '',
    'off disable disabled deactivate stop stops stopped hide hidden no not dont never without remove kill block cancel aus ausschalten abschalten deaktivieren deaktiviere stopp stoppe stoppen verstecke verstecken ausblenden kein keine keinen nicht nie ohne'
  ],
  ['', 'text', 'text texts letter letters words writing schrift texte buchstaben'],
  ['', 'font', 'font fonts typeface schriftart schriftarten'],
  ['', 'text size', 'textsize fontsize schriftgrosse schriftgroesse textgrosse textgroesse'],
  ['', 'read', 'read readable reading lesen lesbar lesbarer'],
  ['', 'size', 'size sizes scale scaling grosse groesse'],
  ['', 'zoom', 'zoom zoomen'],
  ['', 'everything', 'everything alles interface ui oberflache oberflaeche'],
  ['', 'sound', 'sound sounds noise noises audio beep beeps beeping ding dings chime chimes ton tone toene'],
  ['', 'sound', 'gerausch gerausche geraeusch geraeusche klang klange klaenge haptics'],
  ['', 'volume', 'volume loudness lautstarke lautstaerke'],
  [
    '',
    'notification',
    'notification notifications notify notified notifying alert alerts popup popups toast toasts banner'
  ],
  ['', 'notification', 'ping pings benachrichtigung benachrichtigungen benachrichtige meldung meldungen'],
  ['', 'tell', 'tell inform sag melde'],
  ['', 'done', 'done finished finish finishes complete completes completed completion ready fertig'],
  ['', 'fail', 'fail fails failed failure error errors fehler'],
  ['', 'dark', 'dark darker darkness black night dunkel dunkler dunkles dunklen dunkle nacht schwarz'],
  ['', 'light', 'light lighter bright brighter white hell heller helles hellen weiss'],
  ['', 'dark mode', 'darkmode dunkelmodus nachtmodus'],
  ['', 'light mode', 'lightmode hellmodus'],
  ['', 'mode', 'mode modus'],
  ['', 'color', 'color colors colour colours farbe farben'],
  ['', 'theme', 'theme themes skin skins design'],
  ['', 'accent', 'accent akzent'],
  ['', 'accent color', 'akzentfarbe'],
  ['', 'blue', 'blue blau blaue'],
  ['', 'violet', 'violet purple lila violett'],
  ['', 'pink', 'pink rosa'],
  ['', 'red', 'red rot rote'],
  ['', 'orange', 'orange'],
  ['', 'yellow', 'yellow gelb gelbe'],
  ['', 'green', 'green grun gruen grune'],
  ['', 'cyan', 'cyan turquoise turkis tuerkis'],
  ['', 'animation', 'animation animations animate animated motion movement moving effects animationen'],
  ['', 'animation', 'bewegung bewegungen effekt effekte'],
  ['', 'walle', 'walle robot roboter'],
  ['', 'pet', 'pet pets mascot haustier maskottchen'],
  ['', 'walk', 'walk walks walking wander wanders wandering move moves lauf laufe laufen lauft laeuft herumlaufen'],
  ['', 'sleep', 'sleep sleeps sleeping asleep nap rest schlafen schlaf schlaft schlaeft'],
  ['', 'awake', 'awake wake wach'],
  ['', 'talk', 'talk talks talking speak speaks speaking chatter reden redet sprechen spricht'],
  ['', 'cheeky', 'cheeky sulk sulks sulking frech'],
  ['', 'computer', 'computer pc laptop rechner'],
  ['', 'machine', 'machine machines server servers gateway gateways remote ssh'],
  ['', 'language', 'language languages sprache sprachen'],
  ['', 'german', 'german deutsch deutsche'],
  ['', 'english', 'english englisch englische'],
  ['', 'model', 'model models llm brain modell modelle'],
  ['', 'thinking', 'thinking reasoning thoughts denken gedanken'],
  ['', 'fold', 'fold folded collapse collapsed einklappen eingeklappt'],
  ['', 'expand', 'expand expanded unfold ausklappen aufklappen'],
  ['', 'update', 'update updates upgrade aktualisieren aktualisierung aktualisierungen version'],
  ['', 'key', 'key keys apikey apikeys schlussel schluessel'],
  ['', 'keyboard', 'keyboard shortcut shortcuts hotkey hotkeys keybind keybinds keybinding tastatur'],
  ['', 'keyboard', 'tastenkurzel tastenkuerzel tastenkombination tastenkombinationen'],
  ['', 'backup', 'backup backups sichern sicherung'],
  ['', 'cost', 'cost costs price prices pricing spend spending spent money kosten kostet preis preise geld'],
  ['', 'usage', 'usage limit limits verbrauch'],
  ['', 'billing', 'billing subscription plan invoice account abo konto rechnung'],
  ['', 'sidebar', 'sidebar sidepanel seitenleiste'],
  ['', 'background', 'background wallpaper hintergrund hintergrundbild'],
  ['', 'artwork', 'artwork art picture bild'],
  ['', 'tip', 'tip tips hint hints tour tours tipp tipps tutorial tutorials'],
  ['', 'chat', 'chat chats conversation conversations session sessions thread unterhaltung unterhaltungen'],
  ['', 'message', 'message messages nachricht nachrichten'],
  ['', 'transparent', 'transparent transparency translucent glass opacity durchsichtig'],
  ['', 'approval', 'approve approval approvals permission permissions ask asks asking confirm fragen frag frage'],
  ['', 'command', 'command commands befehl befehle'],
  ['', 'run', 'run runs running ausfuhren ausfuehren'],
  ['', 'code', 'code'],
  ['', 'diff', 'diff diffs changes changed anderung anderungen aenderungen'],
  ['', 'emoji', 'emoji emojis reaction reactions'],
  ['', 'preview', 'preview previews embed embeds vorschau'],
  ['', 'link', 'link links'],
  ['', 'width', 'width breite lesebreite'],
  ['less', 'space', 'compact dense tight cramped kompakt eng'],
  ['', 'space', 'space spacing density abstand abstande abstaende'],
  ['', 'welcome', 'welcome splash greeting begrussung begruessung willkommen'],
  ['', 'archive', 'archive archived archiv archiviert archivieren'],
  ['', 'last', 'last previous letzte letzten'],
  ['', 'reopen', 'reopen resume continue'],
  ['', 'open', 'open offnen oeffnen'],
  ['', 'log', 'log logs protokoll'],
  ['', 'voice', 'voice stimme'],
  ['', 'suggest', 'suggest suggestion suggestions autocomplete predict prediction vorschlag vorschlage vorschlaege'],
  ['', 'app', 'app hermes window fenster program programm']
]

/** Words that say nothing about which setting is meant. */
export const FILLER: ReadonlySet<string> = new Set(
  split(
    `a an the my me i im id ive you your u it its is are am was be been being do does did can could cant would should
     will shall may might must let lets make makes making get gets give set sets put turn turns switch change adjust use
     using used uses want wants wanna like need needs please pls plz thanks thank hey hi hello ok okay to of in at by for
     from with into as and or if so that this these those there here when while whenever where what which who how why
     just really very bit little lot much many kind way thing things something anything all every any some one than then now
     still again always have has had got too about setting settings option options look looks he him his she her they
     them we our us screen everyday bring keep stay after before during feel hate dislike annoying
     der die das den dem des ein eine einen einem einer mein meine meinen meinem meiner ich du er sie es wir ihr mir
     mich dir dich bitte mach mache machen macht soll sollen sollte will wollen mochte moechte kann konnen koennen ist
     sind bin hat haben wird werden und oder aber wenn wann wo was wer wie warum welche welches welcher welchen fur
     fuer mit von zu zum zur im am an auf bei nach uber ueber nur noch mal doch etwas viel sehr ganz alle stell stelle
     stellen lass lassen gib schalte schalt ab andern aendern andere wechsel wechseln benutze benutzt nutze einstellung einstellungen`.replace(
      /\s+/g,
      ' '
    )
  )
)

/** Found in many settings, so a match on one of these alone means little. */
const VAGUE: ReadonlySet<string> = new Set(
  split('app mode chat open message tell everything agent list view page new default show time computer last code file')
)

/** Words that turn a wish around. */
export const NEGATIONS: ReadonlySet<string> = new Set(
  split('no not dont never without stop stops kein keine keinen nicht nie ohne stopp stoppe')
)

export const QUESTIONS: ReadonlySet<string> = new Set(
  split('which what where who how why when welches welche welcher welchen was wo wer wie warum wann')
)

/** "Too loud" asks for less of it. */
export const TOO: ReadonlySet<string> = new Set(['too', 'zu'])

/** Joins the names that are written apart, before the text is cut into words. */
const JOINED: readonly (readonly [RegExp, string])[] = [
  [/\bwall[\s-]*[ei]\b/g, 'walle'],
  [/\bdon['’]?t\b/g, 'dont'],
  [/\bcan['’]?t\b/g, 'cant'],
  [/\bapi[\s-]+key/g, 'apikey'],
  [/\bpop[\s-]+up/g, 'popup'],
  [/\bshut\s+up\b/g, 'shutup'],
  [/['’]s\b/g, '']
]

const MEANINGS: ReadonlyMap<string, Meaning> = new Map(
  TABLE.flatMap(([push, concepts, words]) =>
    split(words).map((word): [string, Meaning] => [word, { means: split(concepts), push: push || undefined }])
  )
)

export const isFiller = (word: string): boolean => FILLER.has(word) && !MEANINGS.has(word)
export const weightOf = (concept: string): number => (VAGUE.has(concept) ? 0.45 : 1)

/** Lower case, no accents, no punctuation: "Größer!" and "grosser" are the same word. */
export function toWords(text: string): string[] {
  let plain = text.toLowerCase().replaceAll('ß', 'ss').normalize('NFD').replace(/\p{M}/gu, '')

  for (const [pattern, word] of JOINED) {
    plain = plain.replace(pattern, word)
  }

  return plain.split(/[^\p{L}\p{N}]+/u).filter(Boolean)
}

export const singular = (word: string): string => (/[^s]s$/.test(word) && word.length > 3 ? word.slice(0, -1) : word)

/** What a word stands for; a word outside the table stands for itself. */
export const meaningOf = (word: string): Meaning => MEANINGS.get(word) ?? { means: [singular(word)] }

export const TABLE_WORDS: readonly string[] = [...MEANINGS.keys()]
