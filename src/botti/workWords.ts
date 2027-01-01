import { roots } from '../ai/names'
import { FILLER, index, labelWords, LINK, typedWords, workWord } from '../smartNames'

// The words of work in Hebrew and English: which of them name a matter, which ones many matters have, which ones are only a part of something, which ones say
// what was done, and which ones say nothing about a subject. One idea in every group. Another ending is the same word, so one form is enough.

export type Kind = 'matter' | 'thing' | 'part' | 'person' | 'weak'
/** idle: it says nothing about a subject. lead: so many of its letters are a prefix. own: the name of a system, which is no subject by itself. */
export type Known = { id: string; kind: Kind | 'idle'; lead?: number; own?: boolean }

const MATTERS = 'sales מכירה מכר|invoice חשבונית|order הזמנה|payment תשלום|refund זיכוי החזר|supplier vendor ספק|employee staff עובד|analyst אנליסט|budget תקציב|finance כספים פיננסי|login signin לוגין כניסה התחברות|' +
  'billing חיוב בילינג|payroll salary שכר משכורת|collection גבייה|price pricing מחיר מחירון תמחור|cost עלות עלויות|contract חוזה הסכם|shipping delivery משלוח|campaign קמפיין|forecast תחזית|branch סניף|registration signup הרשמה רישום|' +
  'transaction עסקה|discount הנחה|promotion מבצע|search חיפוש|cart עגלה|checkout|marketing שיווק|security אבטחה|product מוצר|store shop חנות|bank בנק|insurance ביטוח|expense הוצאה|revenue income הכנסה|account חשבון|credit אשראי|contact|subscription מנוי'
const THINGS = 'report דוח|reporting timesheet דיווח|dashboard דשבורד דאשבורד|screen מסך|page עמוד דף|form טופס טפסים|file קובץ קבצים|script סקריפט|job dag גוב|process תהליך|pipeline etl elt פייפליין|load טעינה|' +
  'export ייצוא|import ייבוא|server שרת|api endpoint|interface ממשק|integration אינטגרציה|migration מיגרציה הסבה|connection connector חיבור קישור|permission access הרשאה גישה|alert notification התראה|backup גיבוי|' +
  'environment env סביבה|infrastructure תשתית|ticket קריאה פנייה|user משתמש|system מערכת|site website אתר|' +
  'app application אפליקציה|portal פורטל|email mail מייל|course קורס|workshop סדנה|cloud ענן|speed slow איטיות איטי|translation תרגום|rule חוק|list רשימה|request בקשה|' +
  'question שאלה|answer תשובה|decision החלטה|duplicate כפילות|sync סנכרון סינק|automation אוטומציה|' +
  'database db מסד|warehouse dwh מחסן|tool כלי|interview ראיון|storage אחסון|license רישיון|hardware disk חומרה דיסק|room חדר|network רשת|monitoring ניטור|option|schedule תזמון|proposal הצעה|module מודול|component רכיב'
/** Of a report, a screen or a table. "תיקון שאילתה" and "column mapping" are a step of the matter that is under way, and no matter of their own. */
const PARTS = 'table טבלה טבלאות|fact|dim dimension|stg|map mapping מיפוי|data נתונים דאטה|query sql שאילתה|calculation חישוב|metric kpi measure מדד|formula נוסחה|chart graph visualization visual גרף ויזואליזציה ויזואל|model מודל|code קוד קידוד pr|procedure פרוצדורה|field שדה שדות|row record שורה רשומה|value ערך|filter פילטר סינון|button כפתור|menu תפריט|text טקסט|title כותרת|label תווית|' +
  'icon אייקון|color colour צבע|format פורמט|ui ux|css|frontend פרונט|backend בקאנד|mobile מובייל|responsive רספונסיבי|edge קצה|feature פיצר|message הודעה|logic לוגיקה|parameter פרמטר|index אינדקס|log לוג|view תצוגה|result תוצאה|feedback משוב פידבק|approval אישור|template תבנית'
/** In a system there is work on many matters: "SAP invoices" is about the invoices, and "SAP permissions" is something else. */
const SYSTEMS = 'python|excel אקסל|airflow|bigquery|snowflake|databricks|tableau|looker|powerbi|power|bi|azure|aws|google|microsoft|jira|confluence|slack|git github|docker|kubernetes|spark|kafka|dbt|react|java|ai|crm|erp|utf encoding|' +
  'sap סאפ|priority פריוריטי|salesforce סיילספורס|hubspot|dynamics|netsuite|oracle אורקל|sharepoint שרפוינט|outlook אאוטלוק|windows|linux|android אנדרואיד|ios|fabric|synapse|redshift|postgres postgresql|mysql|mongodb mongo|redis|elasticsearch|' +
  'grafana|jenkins|terraform|angular|qlik|ssis|ssrs|shopify|wordpress וורדפרס|zendesk|servicenow|figma|appstore playstore'
/** What was done. It never makes a matter of its own: the same matter is planned, built, tested and shown. */
const DOING = 'spec specification requirement אפיון איפיון לאפיין דרישה|plan תכנון לתכנן תוכנית תכנית|design architecture layout style styling mockup wireframe sketch עיצוב לעצב דיזיין לייאאוט ארכיטקטורה סקיצה|estimate estimation הערכה|develop development dev implement implementation פיתוח לפתח מימוש יישום תכנות אימפלמנטציה|build בנייה לבנות|write writing wrote כתיבה לכתוב|' +
  'setup install installation configure configuration config סטאפ הקמה להקים התקנה הגדרה להגדיר קונפיגורציה|test qa uat e2e unit regression smoke sanity acceptance validate validation verify טסט טסטים בדיקה לבדוק ולידציה אימות וידוא יחידה רגרסיה סניטי|fix bugfix hotfix correct correction פיקס תיקון לתקן|' +
  'debug debugging troubleshooting investigate investigation דיבאג דיבוג בירור לברר חקירה|improve improvement optimize optimization tuning polish touch שיפור לשפר אופטימיזציה|upgrade שדרוג לשדרג|refactor cleanup clean ריפקטורינג טיוב לטייב ניקוי לנקות סידור לסדר|' +
  'deploy deployment release rollout launch golive דיפלוי שחרור לשחרר הפצה להפיץ השקה העלאה עלייה עליה להעלות|train training onboarding הדרכה הכשרה|update עדכון לעדכן|research learn poc מחקר לימוד למידה ללמוד|' +
  'analyze analysis ניתוח לנתח|review ריוויו סקירה לסקור|prepare preparation prep הכנה להכין|summary summarize סיכום לסכם|document documentation docs תיעוד מסמך|present presentation demo slides מצגת הצגה להציג הדגמה להדגים דמו|respond response reply מענה להשיב|follow tracking מעקב ליווי|' +
  'handover handoff חפיפה מסירה|coordinate coordination תיאום לתאם|change adjust adjustment rename replace convert reduce increase split merge enable disable שינוי לשנות התאמה להתאים הגדלה הקטנה הפחתה החלפה הפרדה איחוד פיצול המרה הפעלה השבתה צמצום הגבלה|compare comparison השוואה להשוות|collect gather איסוף לאסוף קליטה|add addition הוספה להוסיף|remove removal delete הסרה להסיר מחיקה למחוק|complete completion השלמה להשלים|run הרצה להריץ|' +
  'transfer move העברה להעביר מעבר|management manage ניהול לנהל|kickoff התנעה|create creation יצירה ליצור|check checking|close closing סגירה לסגור|open opening פתיחה לפתוח|extend extension expand הרחבה להרחיב'
/** Something is wrong, and the other words say with what. By itself it is what was done, or what fills the days of support: "טיפול בתקלות". */
const TROUBLE = 'problem issue failure fail crash outage בעיה תקלה נכשל כשל כשלון נפילה נפל קריסה תקוע|bug באג|error exception שגיאה'
/**
 * More words of every day, each group behind the idea that it belongs to. Without them "Timeout in login" and "Timeout in search" are one matter, and so are two drafts.
 * What somebody works on is left out: a firewall, a banner, late orders. They are only known as they are written, for "broker" is no slip of "broken".
 */
const MORE = {
  trouble: 'problem broken stuck hang hung freeze frozen unavailable unreachable unstable instability flaky fault faulty defect glitch incident blocker bottleneck malfunction trouble difficulty hiccup deadlock overload overflow ' +
    'כישלון נכשלו נופל קרס נתקע היתקעות תקיעה שבור נשבר מקולקל פגום ליקוי קפוא קופא קפיאה נעצר מנותק מתנתק התנתקות נחסם שיבוש משובש הפרעה|' +
    'error wrong incorrect invalid inaccurate incomplete unclear unreadable mistake typo שגוי מוטעה טעות טעויות|timeout טיימאאוט טיימאוט|empty blank null ריק|delay עיכוב מתעכב|leak leakage דליפה|lost נעלם אבד|corrupt|outdated obsolete stale מיושן|' +
    'mismatch discrepancy inconsistent inconsistency difference diff gap conflict collision overlap הבדל פער סתירה התנגשות התנגשויות קונפליקט',
  weak: 'estimate effort|write draft edit rewrite revise revision proofread טיוטה עריכה לערוך הגהה ניסוח לנסח|fix patch workaround מעקף|debug reproduce repro diagnose root cause תחקור תחקיר לתחקר לחקור תשאול ניפוי|' +
    'improve enhance enhancement optimise tweak refine finalize finalise simplify unify standardize standardise normalize normalise ליטוש פישוט לפשט האחדה|refactor rework revamp overhaul restructure rebuild redo tidy|train explain explanation הסבר להסביר היכרות|' +
    'analyze analyse|summary summarise recap overview intro|document לתעד|respond resend submit|coordinate align יישור ליישר|run rerun repeat execute restart reboot reset reload retry rollback revert ריצה אתחול לאתחל|' +
    'test retest לאמת|deploy redeploy|management manager מנהל מנהלים|setup define reinstall reconfigure|check recheck confirm inspect|open reopen פתוח|change separate combine decrease customize customise apply select cancel|research explore identify determine|prepare arrange rearrange organize organise reorganize היערכות התארגנות|' +
    'plan rethink prioritize prioritise milestone deadline suggest propose recommend חשיבה תעדוף לתעדף|advice advise|' +
    // How it is. That stands in a name, and is no matter.
    'ידני|critical severe קריטי חמור|special specific ספציפי|temporary interim permanent|optional mandatory|legacy|high low long fast heavy גבוה נמוך עמוק ארוך קצר|raw random dummy fake גולמי אקראי|visible hidden מוסתר|' +
    'common identical alternative זהה חלופי|מרחוק|מותאם קבוע מתקדם עתידי',
  part: 'number count percent percentage average quantity מספר כמות אחוז ממוצע|popup modal dialog tooltip חלון חלונית פופאפ טולטיפ|dropdown checkbox toggle דרופדאון|tab לשונית|header footer sidebar|font פונט גופן|schema סכמה|dataset|join lookup|trigger טריגר|payload|parameter threshold|approval signoff approve|chart visualize visualise|filter לסנן|calculation לחשב',
  thing: 'alert warning notify אזהרה|ticket story epic subtask סיפור|speed speedup latency lag laggy sluggish האטה השהיה|question clarification clarify הבהרה|decision decide|schedule reschedule postpone|sync synchronize synchronise|permission authorize authorise|duplicate double כפול כפל|password credentials סיסמה סיסמא|link לינק|total sum amount סכום|list whitelist blacklist|backup snapshot|job cron|automation automatic אוטומטי|refresh רענון לרענן|restore שחזור לשחזר|export extract לייצא|import לייבא|load לטעון|' +
    'guide guideline manual handbook tutorial readme wiki checklist מדריך',
  idle: 'doesn don isn aren wasn weren won wouldn couldn shouldn didn hasn haven hadn cannot cant dont doesnt isnt wont didnt able unable but though although however therefore instead besides once twice always never often sometimes maybe perhaps almost enough else ever ' +
    'together away ahead behind below above beyond under against toward towards upon along except unless whether ok okay thanks hello hi please asap fyi tbd tbc rather certain whole entire multiple numerous couple little tonight afternoon weekend soon ago later latest earlier early meanwhile afterwards otherwise anyway ' +
    'his him itself myself ourselves themselves someone somebody anyone anybody everyone nobody everything something nothing whatever whenever everywhere agenda assistance assist strange weird odd suspicious relevant similar additional extra recent ' +
    'seem seems say says said happen happens occur occurs remain remains become becomes allow require contain contains depends ' +
    'אינו אינה אינם אינן שלא שאין שהם אלא למרות אפילו תמיד כמעט מספיק הנה כאן האם במהלך לבסוף תודה בינתיים כעת כרגע עכשיו מוקדם מאוחר יחסית ממש בדיוק בעיקר כגון למשל לדוגמה לדוגמא להלן לעיל הנל אנא מצורף מעט שאר נותר נותרו נשארו קודם הבא ' +
    'לעזור לסייע לתמוך attend מישהו עצמו עצמי מיידי דחיפות קיימת חלקית פנימית חיצונית ראשית בסיסית נכון מדויק מוזר חשוד רלוונטי דומה מופיע מציג נראה מגיב'
}
/** Meetings and talks: who was there and what it was about is what counts. With whom something was looked through or shown is no subject either. */
const TALK = 'meeting call talk discussion discuss session zoom brainstorm פגישה שיחה ישיבה דיון מפגש זום התייעצות סיעור מוחות', SHOWN = 'review ריוויו סקירה|feedback משוב פידבק|present presentation demo מצגת הצגה להציג הדגמה להדגים דמו|coordinate coordination תיאום לתאם|kickoff התנעה|handover חפיפה|train training הדרכה'
// "Weekly", "דיילי": a time that comes again makes a meeting out of the words beside it.
const PERIOD = 'daily standup דיילי סטנדאפ יומי|weekly וויקלי ויקלי שבועי|monthly חודשי|quarterly רבעוני'
const RITE = 'standup סטנדאפ|retro retrospective רטרו|grooming refinement גרומינג|scrum סקרום'
const BESIDE = 'status סטטוס|team צוות|sprint ספרינט|planning תכנון|review|sync סנכרון סינק|demo'
const GOES = 'המשך המשכתי המשכנו ממשיך להמשיך כנל סיום לסיים סיימתי continue continuation cont contd followup resume ditto finish wrapup again שוב'

const IDLE = FILLER + ' ' + [...LINK].join(' ') +
  // Links and small words
  ' i me we us our ours you your he she they their its it is are was were be been am will would can could should may might must this that these those there here some any all both each every no not yes only just also still again already yet very more most less least ' +
  'other another same such own so as if than then when while where how what which who whom about into from until till up down out over off after before during since because due via per vs regarding re than too much many few several three four five six seven eight nine ten both either etc incl including without within between across around ' +
  // Everyday adjectives, beginnings and ends
  'new old final initial first second third last next previous current quick small big large major minor full partial main basic simple general various misc miscellaneous regular routine ongoing support help maintenance daily weekly monthly quarterly internal external urgent important good bad better best missing ready business ' +
  'start begin beginning end finish done stage step phase part round version way thing stuff item topic subject point detail matter area level side case time date day week month quarter year morning evening night sprint status team ' +
  'monday tuesday wednesday thursday friday saturday sunday january february march april may june july august september october november december jan feb mar apr jun jul aug sep sept oct nov dec ' +
  // Verbs that say nothing about the subject
  'make made get got go goes went going gone do does doing have has had need want try take took put see saw look find found give gave let send sent ask tell told talk met meet keep kept show shown showed wait handle deal solve resolve work use used using come came know think set bring brought ran read ' +
  'production prod staging live customer client ' +
  // Hebrew: links and small words
  'אני אתה אתם אנחנו הוא היא הם הן זה זו זאת זהו אלה אלו אותו אותה אותם שלי שלנו שלו שלה שלהם שלכם לי לנו לו לה להם יש אין לא כן אם כי אז או אבל אך גם רק עוד כבר עדיין שוב כל כלל כולל כולם כמה יותר פחות מאוד קצת הרבה בערך אולי לכן עד מאז בין לפי לפני אחרי לאחר ' +
  'בעקבות לקראת במקום בתוך תוך מתוך דרך ללא בלי כמו כדי לגבי אודות בנושא נושא עניין דבר דברים משהו יחד ביחד לבד הכל מה מי איך איפה מתי למה איזה אשר ליד מעל מתחת כנגד נגד בגלל בשל חוץ לצורך לטובת באמצעות ידי וכו ועוד ' +
  'חדש ישן קיים נוסף אחר אחרון ראשון ראשוני שני שנייה שלישי רביעי חמישי שישי שבת סופי קטן גדול מהיר דחוף חשוב שונה שונים שונות כללי רגיל מלא חלקי מיוחד פנימי חיצוני ראשי בסיסי נדרש חסר מוכן טוב שוטף שוטפת שוטפים שוטפות תמיכה עזרה סיוע תחזוקה מתמשך יומי שבועי חודשי רבעוני שנתי ' +
  'גרסה גרסא גרסאות גירסה שתי שלוש שלושה ארבע ארבעה חמש חמישה שש שישה שבע שבעה שמונה תשע תשעה עשר עשרה התחלה תחילת סיום סוף אמצע שלב חלק סבב פעם פעמים יום ימים שבוע שבועות חודש חודשים רבעון שנה שנים בוקר ערב לילה מועד תאריך זמן מצב מקום סוג כיוון אופן צד רמה פרט פרטים נקודה נקודות דגש ספרינט צוות סטטוס ' +
  'ינואר פברואר מרץ אפריל מאי יוני יולי אוגוסט ספטמבר אוקטובר נובמבר דצמבר ' +
  // Hebrew verbs and what is done with anything
  'היה היתה הייתה היו להיות עשה עשתה לעשות נעשה בוצע ביצוע לבצע טיפול לטפל עבד עבודות לעבוד ניסיון לנסות צריך צריכה אפשר ניתן יכול רוצה לתת לקבל לשלוח שליחה קבלה להביא לשים לראות לבחון בחינה לסיים להתחיל להמשיך לעבור לחזור לדבר להבין לוודא נשלח נבדק נסגר נפתח נוצר נמצא נקבע נמסר נגמר נשאר עודכן הוגדר הותקן הועבר הועלה הוחלט התקבל הסתיים נדחה אושר בוטל תוקן ביקש ביקשה ביקשו מקרה מקרים מקרי עסקי עסקית להכניס להוציא לשמור לחפש למצוא לפתור ' +
  'פרודקשן ייצור לייב לאוויר אוויר משימות לקוח ' +
  `${PERIOD}|${RITE}|${GOES}`.replace(/\|/g, ' ') +
  // Not at work
  ' חופש חופשה מחלה מילואים חג היעדרות הפסקה vacation holiday sick leave break lunch'
/** "שוטף SAP": what else is there is no subject, as long as it names no matter. */
const ROUTINE = 'שוטף שוטפת שוטפים שוטפות routine ongoing misc'
const FOLLOWS = 'אחרי לאחר בעקבות שוב after following since again'
/** Words that another one hides when their endings are cut or that sound like one: "לקוח" stands for whom the hours are, but "לקוחות" is a subject, "מלאי" is not "מלא", and "טיול" no "tool". */
const EXACT = { matter: 'customers clients לקוחות|inventory stock מלאי|leads לידים|rental השכרה השכרות|audit ביקורת ביקורות|visit ביקור ביקורים|' +
    'booth עמדה עמדות|material חומר חומרים|trip טיול טיולים|sharing שיתוף|elevator מעלית מעליות|cooking בישול|lab laboratory מעבדה מעבדות|courier שליח שליחים|appraiser שמאי שמאות|news חדשות|lecturer מרצה מרצים|guarantee ערבות ערבויות|receipt receipts קבלות', part: 'task tasks משימה משימות משימת|performance ביצועים ביצועי|comment comments remark remarks הערה הערות הערת|settings setting|column columns עמודה עמודות עמודת' }

/** With whom, what about, and what stands before something that is said about the subject. */
const WITH = 'עם with w מול', FROM = 'from by של', ABOUT = 'על about regarding re on בנושא לגבי בעניין', WHERE = 'על on in at', WHOM = 'to for on in at בפני', ABOUT_IT = 'for with w from in on at by to into after before per via עבור עם לפי על מול אחרי לפני בתוך מתוך בשביל דרך'

/** The last letters that change with the form and that the app leaves alone: categories, migrate, שינויים. */
const same = (root: string) => root.replace(/(?<=[a-z]{3})y$/, 'i').replace(/(?<=[a-z]{3})ation$/, 'at').replace(/וי$/, 'ו')
export const rootsOf = (word: string) => roots(index(typedWords(word)), 0).map(same)
/** A word as it is written and without what may be a prefix, in the order of its roots. */
export const formsOf = (word: string) => [...index(typedWords(word)).one.keys()].filter(form => form[0] !== '#' && (form.length > 2 || form === word))
const rootOf = (word: string) => rootsOf(word)[0] ?? word
export const isHebrew = (word: string) => /^[א-ת]/.test(word)

function make() {
  const listed = new Map<string, Known>(), whole = new Map<string, Known>(), setOf = (list: string) => new Set(labelWords(list))
  /** Every form of a word leads to the first one of its group. */
  const groups = (list: string) => list.split('|').flatMap(group => { const all = labelWords(group); return all.map((word): [word: string, id: string] => [word, `=${all[0]}`]) }), byRoot = (list: string) => new Map(groups(list).map(([word, id]) => [rootOf(word), id]))
  for (const [list, kind] of [[IDLE, 'idle'], [TALK, 'idle'], [MATTERS, 'matter'], [THINGS, 'thing'], [PARTS, 'part'], [SYSTEMS, 'thing'], [DOING, 'weak'], [TROUBLE, 'weak'], [MORE.trouble, 'weak'], [MORE.weak, 'weak'], [MORE.part, 'part'], [MORE.thing, 'thing'], [MORE.idle, 'idle']] as const)
    for (const [word, id] of groups(list)) if (!listed.has(rootOf(word))) listed.set(rootOf(word), { id: kind === 'idle' ? '' : id, kind, ...(list === SYSTEMS ? { own: true } : {}) })
  for (const kind of ['matter', 'part'] as const) for (const [word, id] of groups(EXACT[kind])) whole.set(word, { id, kind })
  return {
    listed, whole, trouble: new Set(groups(`${TROUBLE}|${MORE.trouble}`).map(([, id]) => id)), talk: byRoot(TALK), shown: byRoot(SHOWN), period: byRoot(PERIOD), rite: byRoot(RITE), beside: byRoot(BESIDE), goes: byRoot(GOES),
    follows: setOf(FOLLOWS), routine: setOf(ROUTINE), with: setOf(WITH), from: setOf(FROM), about: setOf(ABOUT), aboutIt: setOf(ABOUT_IT), where: setOf(WHERE), whom: setOf(WHOM)
  }
}
let made: ReturnType<typeof make> | undefined
/** The lists, ready for use. Made when the first comment is read, for that takes a moment. */
export const lists = () => made ??= make()
/** "תקלה", "bug". */
export const isTrouble = ({ id }: { id: string }) => lists().trouble.has(id)
/** The listed words that a slip or the other alphabet can hide, with what they are. */
export const everyWord = () => labelWords([MATTERS, THINGS, PARTS, SYSTEMS, DOING, TROUBLE, ...Object.values(EXACT)].join('|')).flatMap((word): [string, Known][] => {
  const is = lists().whole.get(word) ?? lists().listed.get(rootOf(word))
  return is && is.kind !== 'idle' ? [[word, is]] : []
})

// "בדקתי", "עברנו", "להעביר", "ordered": what somebody did. "properly" only says how.
const VERB = /^(?:[א-ת]{3,}(?:תי|נו)|לה(?:ת[א-ת]{3,}|[א-ת]{1,3}י[א-ת])|[a-z]{3,}[^e]ed)$/, HOW = /^[a-z]{4,}ly$/
/** What a word is by itself, or its roots when nobody listed it. */
export function usual(word: string): Known | string[] {
  const { listed, whole } = lists(), forms = formsOf(word), roots = rootsOf(word), idea = [...index(typedWords(word)).one.keys()].find(form => form[0] === '#')
  const find = (look: (form: string, i: number) => Known | undefined) => { const at = forms.findIndex(look); return at < 0 ? undefined : { ...look(forms[at], at)!, lead: word.length - forms[at].length } }
  const is = find(form => whole.get(form)) ?? find((_, i) => listed.get(roots[i])) ?? (idea ? { id: idea, kind: 'thing' as const } : undefined)
  // "Orders" are a subject, "ordered" is what was done.
  if (is && !(/[^e]ed$/.test(word) && (is.kind === 'matter' || is.kind === 'thing'))) return is
  if (/^v?\d+$/.test(word) || word.length < (isHebrew(word) ? 3 : 2) || HOW.test(word)) return { id: '', kind: 'idle' }
  if (VERB.test(word)) return { id: roots[0], kind: 'weak' }
  return workWord(word) ? { id: rootOf([...forms].reverse().find(workWord) ?? word), kind: 'thing' } : roots
}
