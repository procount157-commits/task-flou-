import type { Lang } from './i18n';

/** A ready habit: tiny ones take five minutes or less and come with their own reminder. */
export type HabitIdea = { emoji: string; ar: string; en: string; color: string; time?: string; minutes?: number; target_days?: number; daily_count?: number };
export type HabitShelf = { key: string; ar: string; en: string; hintAr: string; hintEn: string; items: HabitIdea[] };

const C = { orange: '#f76707', violet: '#7950f2', blue: '#1c7ed6', teal: '#12b886', pink: '#e64980', indigo: '#5c7cfa', red: '#f03e3e', green: '#37b24d', amber: '#f59f00', cyan: '#1098ad', grape: '#ae3ec9' };

export const HABIT_SHELVES: HabitShelf[] = [
  {
    key: 'mini', ar: 'صغيرة · 5 دقائق', en: 'Tiny · 5 minutes',
    hintAr: 'ابدأ صغيراً جداً: دقيقتان إلى خمس، مع تذكير في وقتها. الصغير المتكرر يصنع الكبير.',
    hintEn: 'Start tiny: two to five minutes, with a reminder at its time. Small and often builds big.',
    items: [
      { emoji: '💧', ar: 'كوب ماء عند الاستيقاظ', en: 'A glass of water on waking', color: C.blue, time: '06:45', minutes: 1 },
      { emoji: '🛏️', ar: 'رتّب سريرك', en: 'Make your bed', color: C.indigo, time: '07:00', minutes: 2 },
      { emoji: '💪', ar: '10 تمارين ضغط', en: '10 push-ups', color: C.orange, time: '07:15', minutes: 3 },
      { emoji: '📖', ar: 'اقرأ صفحتين', en: 'Read two pages', color: C.violet, time: '07:30', minutes: 5 },
      { emoji: '🎯', ar: 'اكتب أهم مهمة لليوم', en: 'Write today’s one task', color: C.red, time: '08:00', minutes: 2 },
      { emoji: '🚶', ar: 'امشِ 5 دقائق', en: 'Walk for 5 minutes', color: C.green, time: '12:30', minutes: 5 },
      { emoji: '🌬️', ar: 'تنفّس عميق دقيقتين', en: 'Two minutes of deep breathing', color: C.teal, time: '13:00', minutes: 2 },
      { emoji: '🤸', ar: 'تمدّد 5 دقائق', en: 'Stretch for 5 minutes', color: C.cyan, time: '16:00', minutes: 5 },
      { emoji: '🗂️', ar: 'رتّب مكتبك', en: 'Tidy your desk', color: C.amber, time: '17:30', minutes: 5 },
      { emoji: '💌', ar: 'رسالة لطيفة لشخص تحبه', en: 'A kind message to someone you love', color: C.pink, time: '19:00', minutes: 3 },
      { emoji: '🔤', ar: 'تعلّم 5 كلمات جديدة', en: 'Learn 5 new words', color: C.grape, time: '20:00', minutes: 5 },
      { emoji: '🙏', ar: '3 أشياء ممتن لها', en: '3 things you are grateful for', color: C.amber, time: '21:30', minutes: 3 },
      { emoji: '📝', ar: 'خطّط لغدك', en: 'Plan tomorrow', color: C.indigo, time: '22:00', minutes: 5 },
      { emoji: '📵', ar: 'الهاتف بعيداً قبل النوم', en: 'Phone away before sleep', color: C.red, time: '22:30', minutes: 1 },
    ],
  },
  {
    key: 'health', ar: 'صحة وجسم', en: 'Health and body', hintAr: 'جسم أقوى، طاقة أكثر طوال اليوم.', hintEn: 'A stronger body, more energy all day.',
    items: [
      { emoji: '🏃', ar: 'تمارين رياضية', en: 'Exercise', color: C.orange, time: '18:00', target_days: 30 },
      { emoji: '💧', ar: 'اشرب 8 أكواب ماء', en: 'Drink 8 glasses of water', color: C.blue, daily_count: 8 },
      { emoji: '👟', ar: '8000 خطوة', en: '8,000 steps', color: C.green, target_days: 30 },
      { emoji: '🥗', ar: 'فطور صحي', en: 'A healthy breakfast', color: C.teal, time: '08:00' },
      { emoji: '🍬', ar: 'يوم بلا سكر', en: 'A day without sugar', color: C.pink, target_days: 21 },
      { emoji: '😴', ar: 'النوم مبكراً', en: 'Sleep early', color: C.indigo, time: '23:00' },
      { emoji: '☀️', ar: 'شمس الصباح 10 دقائق', en: '10 minutes of morning sun', color: C.amber, time: '07:30' },
    ],
  },
  {
    key: 'mind', ar: 'عقل وتعلّم', en: 'Mind and learning', hintAr: 'دقائق كل يوم تتراكم إلى مهارة.', hintEn: 'Minutes a day add up to a skill.',
    items: [
      { emoji: '📚', ar: 'قراءة 20 دقيقة', en: 'Read for 20 minutes', color: C.violet, time: '21:00', target_days: 21 },
      { emoji: '🌍', ar: 'تعلّم لغة', en: 'Learn a language', color: C.cyan, time: '20:00', target_days: 30 },
      { emoji: '🎧', ar: 'بودكاست مفيد', en: 'A useful podcast', color: C.grape },
      { emoji: '✍️', ar: 'كتابة اليومية', en: 'Write the journal', color: C.pink, time: '21:00' },
      { emoji: '🧘', ar: 'التأمل', en: 'Meditation', color: C.teal, time: '06:30' },
      { emoji: '🧠', ar: 'ملخّص ما تعلّمته اليوم', en: 'Sum up what you learned today', color: C.indigo, time: '22:00' },
    ],
  },
  {
    key: 'faith', ar: 'روح وإيمان', en: 'Spirit and faith', hintAr: 'سكينة يومية ثابتة.', hintEn: 'A steady daily calm.',
    items: [
      { emoji: '📿', ar: 'ورد القرآن', en: 'Daily Quran portion', color: C.green, time: '05:30', target_days: 30 },
      { emoji: '🌅', ar: 'أذكار الصباح', en: 'Morning remembrance', color: C.amber, time: '06:00' },
      { emoji: '🌙', ar: 'أذكار المساء', en: 'Evening remembrance', color: C.indigo, time: '17:30' },
      { emoji: '🤲', ar: 'صدقة يومية', en: 'A daily charity', color: C.teal },
      { emoji: '🕌', ar: 'الصلاة في وقتها', en: 'Prayer on time', color: C.cyan, daily_count: 5 },
    ],
  },
  {
    key: 'focus', ar: 'تركيز وإنتاجية', en: 'Focus and work', hintAr: 'وقتك لما يهمّ، لا لما يشتّت.', hintEn: 'Your time for what matters, not what distracts.',
    items: [
      { emoji: '📵', ar: 'لا هاتف بعد الاستيقاظ', en: 'No phone after waking', color: C.red, time: '06:30' },
      { emoji: '🎯', ar: 'أهم مهمة أولاً', en: 'Most important task first', color: C.orange, time: '09:00' },
      { emoji: '⏱️', ar: 'جلسة تركيز 25 دقيقة', en: 'A 25-minute focus session', color: C.violet, time: '10:00', daily_count: 2 },
      { emoji: '🚫', ar: 'لا سوشيال قبل الظهر', en: 'No social media before noon', color: C.pink, target_days: 21 },
      { emoji: '📥', ar: 'صندوق الوارد صفر', en: 'Inbox zero', color: C.blue, time: '16:30' },
      { emoji: '🔁', ar: 'مراجعة اليوم', en: 'Review the day', color: C.teal, time: '21:00' },
    ],
  },
  {
    key: 'people', ar: 'علاقات', en: 'People', hintAr: 'أقرب للذين تحبهم.', hintEn: 'Closer to the people you love.',
    items: [
      { emoji: '☎️', ar: 'اتصل بأهلك', en: 'Call your family', color: C.green, time: '19:30' },
      { emoji: '😊', ar: 'امدح شخصاً بصدق', en: 'Praise someone sincerely', color: C.amber },
      { emoji: '👨‍👩‍👧', ar: 'وقت عائلي بلا هاتف', en: 'Family time without the phone', color: C.pink, time: '20:00' },
      { emoji: '🤝', ar: 'ساعد شخصاً اليوم', en: 'Help someone today', color: C.teal },
    ],
  },
];

// plain glyphs in place of the coloured emoji, one per idea
const GLYPH: Record<string, string> = {
  '💧': 'water', '🛏️': 'bed', '💪': 'barbell', '📖': 'book', '🎯': 'locate', '🚶': 'walk', '🌬️': 'leaf', '🤸': 'body', '🗂️': 'file-tray-full',
  '💌': 'chatbubble-ellipses', '🔤': 'language', '🙏': 'heart', '📝': 'create', '📵': 'phone-portrait', '🏃': 'fitness', '👟': 'footsteps',
  '🥗': 'nutrition', '🍬': 'ice-cream', '😴': 'moon', '☀️': 'sunny', '📚': 'library', '🌍': 'globe', '🎧': 'headset', '✍️': 'pencil',
  '🧘': 'flower', '🧠': 'bulb', '📿': 'book', '🌅': 'partly-sunny', '🌙': 'moon', '🤲': 'gift', '🕌': 'time', '⏱️': 'timer', '🚫': 'ban',
  '📥': 'mail-open', '🔁': 'repeat', '☎️': 'call', '😊': 'happy', '👨‍👩‍👧': 'people', '🤝': 'hand-left',
};
export const ideaIcon = (x: { emoji: string }) => GLYPH[x.emoji] ?? 'ellipse';
export const ideaName = (x: HabitIdea, lang: Lang) => (lang === 'ar' ? x.ar : x.en);
