/**
 * Phonetically rich test sentences designed to exercise difficult consonant clusters,
 * vowels, sibilants, rhotics, and natural prosody for each supported TTS language.
 */

export const TTS_TEST_SAMPLES = Object.freeze({
    de: 'Zwölf große Eichhörnchen prüfen flüsternd frische Zwetschgen, während drei süße Frösche über glitzernde Bäche hüpfen.',
    en: 'Three thoughtful squirrels quietly threw bright sixth-grade whistles through thick autumn shadows, while cheerful robins sang.',
    fr: 'Trois grenouilles joyeuses cueillent des feuilles fraîches près d’un vieux ruisseau où chantent cinq oiseaux bleus.',
    es: 'Tres zorros rápidos cruzan el puente estrecho bajo la lluvia fría, mientras un niño curioso escucha pájaros cantar.',
    it: 'Gli scoiattoli curiosi scelgono ciliegie fresche sugli alberi gialli, mentre una rana chiacchierona salta nel ruscello.',
    ro: 'Șapte șoricei curioși caută ghinde proaspete prin ceața subțire, în timp ce o vrăbiuță cântă liniștită pe creangă.',
    pt: 'Três passarinhos alegres voam sobre flores cheirosas, enquanto um coelho curioso pula pelas folhas molhadas no jardim.',
    nl: 'Drie nieuwsgierige eekhoorns zoeken schitterende kastanjes langs een grote gracht, terwijl vrolijke vogels zachtjes fluiten.',
    zh: '四只松鼠在清晨的小桥边轻声数着新鲜的松果，微风吹过绿色的竹林沙沙作响。',
    ja: '小さなリスが静かな森の小川で、きらきら光る赤い木の実を三つ見つけて嬉しそうに笑いました。',
    ko: '작은 다람쥐가 맑은 시냇가에서 반짝이는 도토리를 줍다가, 숲속 친구들과 즐겁게 노래를 불렀습니다.',
    ru: 'Три шустрых бельчонка ищут свежие шишки в тихой роще, пока жёлтые листья шуршат под лёгким ветром.',
});

export function sampleTextForLang(lang = 'en') {
    const base = String(lang || 'en').toLowerCase().split(/[-_]/)[0];
    return TTS_TEST_SAMPLES[base] || TTS_TEST_SAMPLES.en;
}
