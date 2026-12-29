// Three looks. Each one changes the artwork prompt, the colour grade and the captions.
const STYLES = {
  cinematic: {
    id: 'cinematic',
    name: 'سينمائي هادي',
    desc: 'ألوان دافية وإضاءة ناعمة، كابشن أبيض في النص التحتاني',
    imageSuffix: 'soft warm cinematic film still, shallow depth of field, gentle golden light, muted natural colors, subtle 35mm grain',
    grade: 'eq=saturation=1.03:contrast=1.02',
    captions: { fontSize: 74, primary: '&H00FFFFFF', outline: '&H00141414', borderStyle: 1, outlineW: 5, shadow: 3, marginV: 260, maxChars: 26, bold: false }
  },
  bold: {
    id: 'bold',
    name: 'نص كبير جريء',
    desc: 'كابشن كبير بلون ذهبي وحدود تقيلة، صور بتباين عالي',
    imageSuffix: 'high contrast dramatic lighting, bold graphic composition, strong saturated color, poster-like framing',
    grade: 'eq=saturation=1.14:contrast=1.08',
    captions: { fontSize: 98, primary: '&H006BC4FF', outline: '&H00000000', borderStyle: 1, outlineW: 9, shadow: 5, marginV: 420, maxChars: 18, bold: true }
  },
  documentary: {
    id: 'documentary',
    name: 'وثائقي',
    desc: 'ألوان باردة واقعية، كابشن على خلفية شفافة زي التقارير',
    imageSuffix: 'documentary photography, natural available light, desaturated cool tones, realistic texture, reportage feel',
    grade: 'eq=saturation=0.74:contrast=1.04',
    captions: { fontSize: 62, primary: '&H00FFFFFF', outline: '&H99000000', borderStyle: 3, outlineW: 14, shadow: 0, marginV: 240, maxChars: 34, bold: false }
  }
};

function get(id) { return STYLES[id] || STYLES.cinematic; }
function list() { return Object.keys(STYLES).map(function (k) { const s = STYLES[k]; return { id: s.id, name: s.name, desc: s.desc }; }); }

module.exports = { STYLES: STYLES, get: get, list: list };
