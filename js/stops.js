// 站點資料：index 必須和 tools/compile_targets.py 的 NAMES 順序一致
// 英文內容是原型用的暫定版，拿到「行健萬里路」課程計畫後再替換
export const STOPS = [
  {
    id: 'station', index: 0,
    zh: '高雄車站', en: 'Kaohsiung Station',
    ride: '火車 train',
    hint: '找到壁畫左邊、有拱形屋頂和車站標誌的「高雄車站」',
    speak: 'Welcome to Kaohsiung Station! Our school is near the station.',
    read: 'This is Kaohsiung Station.',
    quiz: { q: 'This is a ____.', options: ['station', 'zoo', 'park'], answer: 'station' },
    audio: 'assets/audio/station.mp3',
  },
  {
    id: 'tram', index: 2,
    zh: '高雄輕軌', en: 'Kaohsiung Light Rail',
    ride: '輕軌 light rail',
    hint: '找到壁畫右邊、白綠色的「輕軌列車」',
    speak: 'All aboard! I go by light rail. Ding ding!',
    read: 'I go by light rail.',
    quiz: { q: 'I go by ____.', options: ['plane', 'light rail', 'boat'], answer: 'light rail' },
    audio: 'assets/audio/tram.mp3',
  },
  {
    id: 'pagoda', index: 1,
    zh: '龍虎塔', en: 'Dragon and Tiger Pagodas',
    ride: '觀光巴士 sightseeing bus',
    hint: '找到壁畫左上方、有龍和老虎的「龍虎塔」',
    speak: 'Look! A dragon and a tiger. They say, roar!',
    read: 'Look! A dragon and a tiger.',
    quiz: { q: 'The tiger is ____.', options: ['blue', 'pink', 'yellow'], answer: 'yellow' },
    audio: 'assets/audio/pagoda.mp3',
  },
];

export const byIndex = (i) => STOPS.find((s) => s.index === i);
export const byId = (id) => STOPS.find((s) => s.id === id);
