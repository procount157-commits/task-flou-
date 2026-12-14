import type { Lang } from './i18n';

export type MuseKind = 'aware' | 'alert' | 'drive';
export type MuseQuestion = { q: string; kind: MuseKind };

// The hour's questions. aware: look at what you are doing; alert: something is slipping; drive: go.
const AR: Record<MuseKind, string[]> = {
  aware: [
    'هل ما تعمله الآن سيفيدك بعد سنة؟',
    'هل ما تفعله يضيف لك شيئاً، أم يملأ الوقت فقط؟',
    'هل اخترت هذه الساعة، أم اختارتها العادة؟',
    'أين عقلك الآن؟ هنا، أم في مكان آخر؟',
    'ما الشعور الذي يقود قراراتك في هذه اللحظة؟',
    'لو رآك الشخص الذي تريد أن تكونه، ماذا سيقول لك؟',
    'ما الذي تتجنبه بانشغالك بهذا؟',
    'كيف جسمك الآن؟ هل شربت ماءً؟ هل تحرّكت؟',
    'ما الشيء الواحد الذي لو أنجزته اليوم لنمت مرتاحاً؟',
    'هل تتقدم، أم تدور في المكان نفسه؟',
    'من المستفيد من وقتك الآن: أنت أم غيرك؟',
    'خذ نفساً عميقاً: ما الأهم فعلاً في هذه الساعة؟',
    'ما الذي تعلمته في الساعة الماضية؟',
    'هل هذا هو أفضل استخدام لطاقتك الآن؟',
    'ما الكذبة الصغيرة التي تقولها لنفسك اليوم؟',
  ],
  alert: [
    'كم مرة فتحت الهاتف بلا سبب هذه الساعة؟',
    'الساعة التي مضت لن تعود. هل كانت تستحق؟',
    'هل أنت مشغول، أم منتج؟',
    'ما المهمة التي تؤجلها منذ أيام؟ ابدأ بها الآن بخمس دقائق.',
    'لو استمررت هكذا حتى الليل، هل ستكون راضياً؟',
    'انتبه: هل دخلت دوّامة التصفح؟ اخرج منها الآن.',
    'يومك ينقص ساعة. ماذا ستفعل بالباقي؟',
    'هل تنتظر المزاج المناسب؟ المزاج يأتي بعد البداية.',
    'ما الثمن الذي ستدفعه غداً لأنك أجّلت اليوم؟',
    'هل تعرف ما ستفعله في الساعة القادمة بالضبط؟',
    'التعب حقيقي، أم هروب؟ إن كان حقيقياً فارتَح بلا هاتف.',
    'ما الذي سرق تركيزك قبل قليل؟ أبعده عن يدك.',
  ],
  drive: [
    'أنت أقرب إلى هدفك من الأمس. ما الخطوة التالية؟',
    'عشر دقائق بتركيز كامل الآن تساوي ساعة مشتتة. جاهز؟',
    'تخيّل نفسك وقد وصلت. ماذا فعلت في مثل هذه الساعة؟',
    'قم بأصغر خطوة ممكنة الآن. الصغير المتكرر يصنع الكبير.',
    'أنت قادر على أصعب مما تظن. ما الذي ستثبته لنفسك اليوم؟',
    'الناجح لا ينتظر الظروف. ما الذي تستطيع بدءه حالاً؟',
    'كل خبير كان مبتدئاً لم يتوقف. هل ستكمل؟',
    'ما الإنجاز الذي ستفتخر به آخر اليوم؟',
    'من يعتمد عليك؟ اعمل هذه الساعة من أجله.',
    'تذكّر لماذا بدأت. هل ما زال السبب يستحق؟ إذن تحرّك.',
    'الانضباط ساعة، والندم سنوات. أيهما تختار الآن؟',
    'اجعل الساعة القادمة أفضل ساعات يومك. بماذا تبدأ؟',
    'خطوة واحدة شجاعة الآن. ما هي؟',
  ],
};
const EN: Record<MuseKind, string[]> = {
  aware: [
    'Will what you are doing now matter a year from today?',
    'Is this adding something to you, or only filling time?',
    'Did you choose this hour, or did habit choose it?',
    'Where is your mind right now?',
    'What feeling is steering you at this moment?',
    'What are you avoiding by being busy with this?',
    'How is your body? Water? Movement?',
    'What one thing, done today, would let you sleep well?',
    'What did the last hour teach you?',
  ],
  alert: [
    'How many times did you open your phone for no reason this hour?',
    'That hour will not come back. Was it worth it?',
    'Are you busy, or productive?',
    'What have you put off for days? Give it five minutes now.',
    'If you go on like this until night, will you be content?',
    'What will tomorrow pay for today’s delay?',
    'What stole your focus just now? Move it out of reach.',
  ],
  drive: [
    'You are closer than yesterday. What is the next step?',
    'Ten focused minutes now beat a distracted hour. Ready?',
    'Picture yourself having made it. What did you do at this hour?',
    'Take the smallest step you can, right now.',
    'What will you be proud of tonight?',
    'Remember why you started. Still worth it? Then move.',
    'One brave step now. Which one?',
  ],
};

// aware, alert, drive, aware, … so two questions of the same temper never follow each other
export function museBank(lang: Lang, extra: MuseQuestion[] = []): MuseQuestion[] {
  const src = lang === 'ar' ? AR : EN;
  const all: Record<MuseKind, string[]> = { aware: [...src.aware], alert: [...src.alert], drive: [...src.drive] };
  // the personal ones the AI wrote today come first in each family
  for (const x of [...extra].reverse()) all[x.kind]?.unshift(x.q);
  const out: MuseQuestion[] = [];
  const kinds: MuseKind[] = ['aware', 'alert', 'drive'];
  for (let i = 0; i < Math.max(...kinds.map((k) => all[k].length)); i++) for (const kind of kinds) if (all[kind][i]) out.push({ q: all[kind][i], kind });
  return out;
}

// A question a day to open the journal with.
export const JOURNAL_PROMPTS: Record<Lang, string[]> = {
  ar: [
    'ما اللحظة التي تريد أن تتذكرها من اليوم؟', 'ما الذي أثقل صدرك اليوم؟ اكتبه كما هو.', 'متى شعرت أنك على حقيقتك اليوم؟', 'لو كان يومك فيلماً، ماذا تسمّيه؟',
    'من الشخص الذي ترك أثراً فيك اليوم؟ ولماذا؟', 'ما القرار الذي تؤجله؟ ما الذي يخيفك فيه؟', 'ماذا تعلمت عن نفسك هذا الأسبوع؟', 'اكتب رسالة قصيرة لنفسك بعد سنة.',
    'ما العادة التي تسرق منك أكثر مما تعطيك؟', 'ما الشيء البسيط الذي أسعدك اليوم؟', 'بماذا كنت ستنصح صديقاً يعيش يومك؟', 'ما الذي تريد أن تسامح نفسك عليه؟',
    'ما الذي يستحق أن تقول له لا؟', 'متى كنت شجاعاً اليوم، ولو قليلاً؟', 'ما الذي تغيّر فيك منذ سنة؟', 'ما الحلم الذي لم تخبر به أحداً؟',
    'ما الذي فعلته اليوم ولم يلاحظه أحد؟', 'صف مكانك الآن: ماذا ترى وتسمع؟', 'ما الفكرة التي تدور في رأسك بلا توقف؟', 'ما أفضل محادثة خضتها مؤخراً؟',
  ],
  en: [
    'Which moment of today do you want to remember?', 'What weighed on you today? Write it as it is.', 'If today were a film, what would you call it?', 'Who left a mark on you today, and why?',
    'Which decision are you putting off? What scares you about it?', 'Write a short letter to yourself a year from now.', 'What small thing made you happy today?', 'What would you tell a friend living your day?',
    'What deserves a no from you?', 'When were you brave today, even a little?', 'What has changed in you in a year?', 'What thought keeps circling your mind?',
  ],
};

// What the ringing alarm says to someone still under the covers.
const WAKE: Record<Lang, string[]> = {
  ar: [
    'قُم! يومك الجديد ينتظرك.', 'كل صباح فرصة لم تُمنح لك أمس.', 'أنت أقوى من السرير.', 'البداية الآن أسهل من الندم الليلة.', 'افتح عينيك: اليوم تقترب خطوة من حلمك.',
    'من ينهض الآن يسبق يومه.', 'دقيقة شجاعة واحدة تكفي: ارفع الغطاء وقُم.', 'الناجحون متعبون أيضاً، لكنهم نهضوا.', 'وعدتَ نفسك أمس. أوفِ بوعدك الآن.', 'الصباح هدية، لا تتركها مغلقة.',
    'انهض لأجل من يعتمد عليك.', 'كل يوم تنهض فيه مبكراً هو نصر صغير.', 'أحلامك لن تتحقق وأنت نائم.', 'اجعل أول انتصار اليوم هو هذا.', 'هواء الصباح لك وحدك الآن.', 'خطوة، ثم خطوة، ثم ستشكر نفسك.',
  ],
  en: [
    'Get up! A new day is waiting.', 'You are stronger than this bed.', 'Starting now is easier than regret tonight.', 'One brave minute: covers off, feet down.', 'You promised yourself last night. Keep it.',
    'Today you get one step closer.', 'Make this the first win of the day.', 'Morning is a gift. Open it.', 'Dreams need you awake.', 'One step, then another, then you will thank yourself.',
  ],
};
export const wakeLines = (lang: Lang = 'ar') => [...WAKE[lang]].sort(() => Math.random() - 0.5);

// Asked during the hour card's minute of pause, before the phone takes over.
const PAUSE: Record<Lang, string[]> = {
  ar: [
    'هل تريد حقاً استخدام الهاتف الآن؟', 'أم أنك تشعر بالملل فقط؟', 'هل تهرب من شيء؟ ما هو؟', 'ما المهمة التي لو أنجزتها الآن ستصبح أفضل؟',
    'ماذا سيقول عنك نفسك بعد ساعة؟', 'ما الخطوة الصغيرة التي تؤجّلها؟', 'هل هذا ما اخترته، أم ما جذبك؟', 'لو أُغلق الهاتف الآن، ماذا ستفعل؟',
    'ما الذي يستحق انتباهك في هذه اللحظة؟', 'خذ نفساً عميقاً… ماذا تشعر الآن؟',
  ],
  en: [
    'Do you really want to use the phone now?', 'Or are you just bored?', 'Are you running from something? What?', 'Which task, done now, would make you better?',
    'What will you say about this hour an hour from now?', 'What small step are you putting off?', 'Did you choose this, or did it pull you?', 'If the phone switched off now, what would you do?',
    'What deserves your attention right now?', 'Take a deep breath… what do you feel?',
  ],
};
export const pauseLines = (lang: Lang = 'ar') => [PAUSE[lang][0], ...PAUSE[lang].slice(1).sort(() => Math.random() - 0.5)];
