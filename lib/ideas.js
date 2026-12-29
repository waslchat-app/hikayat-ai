// Ideas, genres, voices and the DEMO script generator (templated, no AI).
// Everything in this file is written by hand - nothing here is AI generated.

const GENRES = [
  { id: 'thriller', name: 'تشويق وغموض' },
  { id: 'horror', name: 'رعب' },
  { id: 'drama', name: 'دراما إنسانية' },
  { id: 'motivation', name: 'تحفيزي' },
  { id: 'kids', name: 'أطفال' },
  { id: 'romance', name: 'رومانسي هادي' },
  { id: 'religious', name: 'تأملي / ديني' },
  { id: 'funny', name: 'كوميدي' }
];

const IDEAS = [
  { id: 'taxi', genre: 'thriller', title: 'اللي نسيته في التاكسي', idea: 'حد نسي شنطة في تاكسي، ولما رجع ياخدها لقى جواها حاجة متخصهوش خالص' },
  { id: 'salam', genre: 'horror', title: 'الراجل اللي كان بيسلم عليا كل يوم', idea: 'راجل غريب كان بيسلم على البطل كل يوم في نفس المكان، ولما سأل عنه عرف إنه مات من سنين' },
  { id: 'jacket', genre: 'drama', title: 'الفلوس اللي في جاكيت أمي', idea: 'ولد لقي فلوس مخبية في جاكيت أمه القديم وعرف إنها كانت بتوفرها عشانه' },
  { id: 'exam', genre: 'motivation', title: 'الامتحان اللي غيّر حياتي', idea: 'طالب رسب في امتحان وحس إن الدنيا قفلت، وبعد سنين بقى هو اللي بيصحح الامتحان' },
  { id: 'cafe', genre: 'romance', title: 'قهوة على الرصيف', idea: 'اتنين بيشربوا قهوة كل يوم في نفس القهوة ومش بيتكلموا، لحد يوم ما القهوة قفلت' },
  { id: 'moon', genre: 'kids', title: 'الطفل اللي كان بيحكي مع القمر', idea: 'طفل بيحكي مع القمر كل ليلة، والقمر بيرد عليه في حلمه' },
  { id: 'job', genre: 'funny', title: 'آخر يوم في الشغل', idea: 'موظف قرر يستقيل في آخر يوم، وكل اللي كان بيكرهه في الشغل بقى بيودّعه' },
  { id: 'trip', genre: 'religious', title: 'الرحلة اللي مكنتش عارف آخرها', idea: 'حد ركب ميكروباص مش عارف رايح فين، ووصل لمكان غيّر نظرته لحياته' },
  { id: 'phone', genre: 'horror', title: 'الموبايل اللي رن من رقمه', idea: 'موبايل حد رن من رقمه هو، واللي رد كان بيحكي بصوته' },
  { id: 'icecream', genre: 'drama', title: 'عربية الأيس كريم', idea: 'حد سمع صوت عربية الأيس كريم اللي كان بيسمعه وهو صغير، وافتكر أبوه' }
];

// Gemini prebuilt voices we offer. Free tier TTS.
const VOICES = [
  { id: 'Charon', name: 'شارون — راجل هادي وعميق' },
  { id: 'Kore', name: 'كوري — ست واضحة وحازمة' },
  { id: 'Sulafat', name: 'سولافات — صوت دافي' },
  { id: 'Achird', name: 'أشيرد — ودود وقريب' },
  { id: 'Sadaltager', name: 'سادالتاجر — راوي عالم' },
  { id: 'Aoede', name: 'أويدي — خفيف ومرح' },
  { id: 'Puck', name: 'باك — شبابي ومتحمس' },
  { id: 'Zephyr', name: 'زيفير — مشرق' }
];

const GENRE_LABEL = Object.fromEntries(GENRES.map(g => [g.id, g.name]));

// ---------- demo (templated) script ----------
// Fills a fixed Egyptian-Arabic story skeleton with the user's idea.
// Every sentence below is a hand-written template, not AI output.
function demoScript(ideaText, genre, sceneCount) {
  const idea = String(ideaText || '').trim() || 'حد لقى حاجة غريبة في يوم عادي';
  const g = GENRE_LABEL[genre] || GENRE_LABEL.drama;
  const n = Math.min(14, Math.max(3, Number(sceneCount) || 5));
  const short = idea.replace(/\s+/g, ' ').slice(0, 90);

  const beats = [
    {
      nar: `تخيل معايا: ${short}. الدنيا كانت ماشية عادي خالص، مفيش حاجة تقول إن اليوم ده هيبقى مختلف.`,
      img: 'a quiet Egyptian street at golden hour, warm dusty light, everyday life, cinematic'
    },
    {
      nar: `وفي لحظة واحدة، كل حاجة اتغيرت. حاجة صغيرة خلت البطل يوقف مكانه ويسأل نفسه: هو ده بجد بيحصل؟`,
      img: 'a person standing still in a busy street, shallow depth of field, tense atmosphere, cinematic'
    },
    {
      nar: `جرّب يطنّش، جرّب يقول لنفسه ده مجرد صدفة. بس الفضول كان أقوى منه، وراح يشوف بنفسه.`,
      img: 'a hand pushing open an old wooden door, dim light inside, suspense, cinematic'
    },
    {
      nar: `وهنا كانت الصدمة. اللي لقاه قدامه مكنش في الحسبان، ومن هنا القصة بقت ماشية في اتجاه تاني خالص.`,
      img: 'a dramatic reveal in a dim room, single light source, mystery, cinematic'
    },
    {
      nar: `وصل للحظة اللي لازم يختار فيها: يكمّل ويواجه الحقيقة، ولا يرجع لحياته القديمة ويتظاهر إنه ماشافش حاجة؟`,
      img: 'a close-up of a conflicted face lit from the side, dramatic shadows, cinematic'
    },
    {
      nar: `اللي حصل بعد كده خلاه يفهم حاجة واحدة: في حاجات بتحصل لنا مش عشان نعرف حكايتها، لكن عشان نغيّر حاجة جوه نفسنا.`,
      img: 'sunrise over rooftops, hopeful warm colors, calm ending, cinematic'
    },
    {
      nar: `وهنا بدأ يسأل نفسه أسئلة مكنش عايز يسألها: هو أنا اللي اخترت الطريق ده، ولا الطريق هو اللي اختارني؟`,
      img: 'a person sitting alone on worn stairs, dim lamp light, contemplative mood, cinematic'
    },
    {
      nar: `افتكر مواقف صغيرة كان فاكرها عادية، ولقى إنها هي اللي ركّبت الشخص اللي هو بقى عليه دلوقتي.`,
      img: 'a montage-like single frame of old family photos on a table, warm lamp, nostalgic, cinematic'
    },
    {
      nar: `جرّب يحكي لحد قريب منه، بس الكلام كان صعب. فضل يلف ويدور، وفي الآخر قال جملة واحدة بس.`,
      img: 'two people talking quietly on a balcony at dusk, city behind them, intimate, cinematic'
    },
    {
      nar: `والجملة دي كانت كفاية. أول مرة حس إن حد فهمه من غير ما يشرح كتير.`,
      img: 'a close-up of two hands, one resting on another, soft window light, tender, cinematic'
    },
    {
      nar: `بعدها بأسبوع، حاجة صغيرة حصلت غيّرت كل حاجة. مش معجزة، بس كانت في التوقيت الصح بالظبط.`,
      img: 'a single bright window in a dark building at night, hopeful contrast, cinematic'
    },
    {
      nar: `وهنا فهم الدرس: الحياة مش بتستنى لما تبقى جاهز، هي بتبدأ وانت لسه بتتعلم.`,
      img: 'a wide shot of a person walking into morning light on an empty street, hopeful, cinematic'
    },
    {
      nar: `وكل اللي فات، بقى مجرد مقدمة لحاجة أكبر. لأن اللي جاي كان أهم بكتير من اللي راح.`,
      img: 'an open road leading to distant mountains at sunrise, sense of journey, cinematic'
    },
    {
      nar: `لو حصل معاك حاجة زي كده، هتعمل إيه؟ اكتب لي في الكومنتات، ولو القصة عجبتك اعمل متابعة عشان الجزء التاني.`,
      img: 'a calm night city view from a rooftop, soft lights, reflective mood, cinematic'
    }
  ];

  const scenes = [];
  for (let i = 0; i < n; i++) {
    const b = beats[Math.min(i, beats.length - 1)];
    scenes.push({
      narration: b.nar,
      imagePrompt: `${b.img}, vertical 9:16 composition, ${g.includes('رعب') ? 'eerie dark palette' : 'rich cinematic color grading'}, no text, no watermark`
    });
  }
  const title = `قصة "${short.slice(0, 40)}" | ${g}`;
  return {
    title,
    genre,
    logline: `قصة ${g} بالعامية المصرية عن: ${short}`,
    scenes,
    youtubeTitle: `${title} #قصص #حكايات`,
    description: `قصة ${g} بالعامية المصرية.\n${short}\n\nلو عجبتك اعمل متابعة ومنشن لصاحبك.`,
    hashtags: ['#قصص', '#حكايات', '#قصص_مصرية', '#عامية', '#حكايات_AI']
  };
}

module.exports = { GENRES, IDEAS, VOICES, GENRE_LABEL, demoScript };
