// games/logic/quiz — head-to-head question games: Word scramble and Trivia. Both players
// answer every question at once (turn() is null); when both answers are in, the question is
// scored, kept in the history and the next one shows. Most points after ROUNDS wins. Pure;
// the questions are drawn in init() (match.js hands the whole state to the other phone).
import { shuffle } from "./ai.js";

export const ROUNDS = 10;

export const WORDS = `APPLE BANANA CHERRY GRAPE LEMON MANGO PEACH PEAR PLUM MELON ORANGE PAPAYA DURIAN COCONUT
BREAD BUTTER CHEESE COOKIE NOODLE RICE SUGAR HONEY PEPPER SALAD SOUP PIZZA PASTA BURGER TOAST CANDY
TABLE CHAIR SOFA LAMP CLOCK MIRROR PILLOW BLANKET WINDOW DOOR CARPET SHELF DRAWER KETTLE SPOON FORK
PLATE BOWL GLASS BOTTLE BASKET BUCKET CANDLE BRUSH COMB TOWEL SOAP PHONE CAMERA LAPTOP PENCIL
PAPER BOOK LETTER STAMP TICKET WALLET POCKET JACKET SHIRT SKIRT SOCKS SHOES SCARF GLOVES BOOTS
GARDEN FLOWER TULIP ROSE DAISY LILY ORCHID TREE FOREST RIVER OCEAN BEACH ISLAND MOUNTAIN VALLEY DESERT
CLOUD RAIN STORM THUNDER SNOW WIND SUNNY RAINBOW SUMMER WINTER AUTUMN SPRING MORNING EVENING NIGHT
KITTEN PUPPY RABBIT TURTLE PARROT TIGER LION ZEBRA MONKEY PANDA KOALA DOLPHIN WHALE SHARK PENGUIN EAGLE
HORSE DONKEY SHEEP GOAT CHICKEN DUCK GOOSE MOUSE SPIDER BUTTERFLY BEETLE SNAIL FROG OTTER
GUITAR PIANO DRUM VIOLIN SINGER DANCER MOVIE MUSIC PARTY PICNIC HOLIDAY TRAVEL PLANET ROCKET
DOCTOR NURSE TEACHER BAKER FARMER PILOT SAILOR ARTIST SCHOOL MARKET TEMPLE BRIDGE STREET CASTLE`.split(/\s+/).filter(Boolean);

// [question, correct answer, three wrong answers]
export const TRIVIA = [
  ["What is the capital of Malaysia?", "Kuala Lumpur", "Putrajaya", "Penang", "Johor Bahru"],
  ["Which Malaysian state is home to Mount Kinabalu?", "Sabah", "Sarawak", "Pahang", "Perak"],
  ["What is the national flower of Malaysia?", "Hibiscus", "Orchid", "Jasmine", "Lotus"],
  ["Which fruit is called the 'king of fruits' in Southeast Asia?", "Durian", "Mango", "Rambutan", "Mangosteen"],
  ["Nasi lemak rice is cooked in what?", "Coconut milk", "Chicken stock", "Green tea", "Pandan juice only"],
  ["What year did Malaya gain independence?", "1957", "1963", "1945", "1971"],
  ["The Petronas Twin Towers are in which city?", "Kuala Lumpur", "Singapore", "Bangkok", "Jakarta"],
  ["What is the currency of Malaysia?", "Ringgit", "Rupiah", "Baht", "Peso"],
  ["Which island is known as the 'Pearl of the Orient'?", "Penang", "Langkawi", "Tioman", "Redang"],
  ["Teh tarik is famous for being…", "Poured back and forth", "Served frozen", "Made with coffee", "Served in coconuts"],
  ["Which animal is on Malaysia's coat of arms?", "Tiger", "Elephant", "Hornbill", "Eagle"],
  ["Sarawak is often called the 'Land of the…'?", "Hornbills", "Tigers", "Turtles", "Orangutans only"],
  ["Roti canai is usually eaten with?", "Dhal or curry", "Maple syrup", "Ketchup", "Soy milk"],
  ["Which Malaysian city is a UNESCO World Heritage Site along with George Town?", "Melaka", "Ipoh", "Kuching", "Seremban"],
  ["What is 'congkak' played with?", "Seeds or shells in holes", "Cards", "Dice", "A shuttlecock"],
  ["Sepak takraw is like volleyball, but players use their…", "Feet", "Heads only", "Rackets", "Elbows"],
  ["Which is the largest planet in our solar system?", "Jupiter", "Saturn", "Neptune", "Earth"],
  ["Which planet is known as the Red Planet?", "Mars", "Venus", "Mercury", "Jupiter"],
  ["What gas do plants absorb from the air?", "Carbon dioxide", "Oxygen", "Nitrogen", "Helium"],
  ["What is H2O better known as?", "Water", "Salt", "Hydrogen gas", "Sugar"],
  ["How many legs does a spider have?", "8", "6", "10", "12"],
  ["What is the boiling point of water at sea level?", "100 °C", "90 °C", "120 °C", "80 °C"],
  ["What is the hardest natural substance?", "Diamond", "Gold", "Iron", "Quartz"],
  ["Which organ pumps blood around the body?", "Heart", "Lungs", "Liver", "Kidneys"],
  ["How many bones does an adult human have?", "206", "186", "226", "306"],
  ["What is the closest star to Earth?", "The Sun", "Sirius", "Polaris", "Alpha Centauri A"],
  ["What do bees make?", "Honey", "Milk", "Silk", "Wax paper"],
  ["Which is the smallest planet in our solar system?", "Mercury", "Mars", "Pluto", "Venus"],
  ["What force keeps us on the ground?", "Gravity", "Magnetism", "Friction", "Static"],
  ["What part of the plant makes food using sunlight?", "Leaves", "Roots", "Flowers", "Bark"],
  ["Which metal is liquid at room temperature?", "Mercury", "Lead", "Tin", "Aluminium"],
  ["Light travels fastest through…", "A vacuum", "Water", "Glass", "Air"],
  ["What is the chemical symbol for gold?", "Au", "Ag", "Gd", "Go"],
  ["What is the largest ocean on Earth?", "Pacific", "Atlantic", "Indian", "Arctic"],
  ["Which is the longest river in the world (by most measures)?", "Nile", "Amazon", "Yangtze", "Mississippi"],
  ["What is the capital of Japan?", "Tokyo", "Kyoto", "Osaka", "Seoul"],
  ["What is the capital of Australia?", "Canberra", "Sydney", "Melbourne", "Perth"],
  ["Which country has the most people?", "India", "China", "USA", "Indonesia"],
  ["In which country are the pyramids of Giza?", "Egypt", "Mexico", "Peru", "Greece"],
  ["What is the capital of France?", "Paris", "Lyon", "Nice", "Marseille"],
  ["Which continent is the Sahara Desert on?", "Africa", "Asia", "Australia", "South America"],
  ["Mount Everest is on the border of Nepal and…", "China", "India", "Bhutan", "Pakistan"],
  ["Which country is shaped like a boot?", "Italy", "Spain", "Greece", "Portugal"],
  ["What is the capital of Thailand?", "Bangkok", "Chiang Mai", "Phuket", "Hanoi"],
  ["Which country is home to the kangaroo?", "Australia", "New Zealand", "South Africa", "Brazil"],
  ["What is the capital of Indonesia (until its move to Nusantara)?", "Jakarta", "Bali", "Surabaya", "Bandung"],
  ["Which is the largest country by area?", "Russia", "Canada", "China", "USA"],
  ["How many continents are there?", "7", "5", "6", "8"],
  ["The Great Wall is in which country?", "China", "Japan", "Korea", "Mongolia"],
  ["Which city is known as the Big Apple?", "New York", "Los Angeles", "Chicago", "London"],
  ["What language is spoken in Brazil?", "Portuguese", "Spanish", "Brazilian", "French"],
  ["Which country gave the Statue of Liberty to the USA?", "France", "UK", "Spain", "Italy"],
  ["What is the capital of South Korea?", "Seoul", "Busan", "Pyongyang", "Incheon"],
  ["Which is the smallest country in the world?", "Vatican City", "Monaco", "Singapore", "Malta"],
  ["Which country is famous for maple syrup?", "Canada", "Sweden", "Norway", "Scotland"],
  ["Sushi comes from which country?", "Japan", "China", "Korea", "Vietnam"],
  ["Which spice gives curry its yellow colour?", "Turmeric", "Saffron", "Paprika", "Cumin"],
  ["Guacamole is made mainly from?", "Avocado", "Peas", "Cucumber", "Lime"],
  ["Which nut is used to make marzipan?", "Almond", "Peanut", "Cashew", "Walnut"],
  ["What is tofu made from?", "Soybeans", "Rice", "Wheat", "Chickpeas"],
  ["Which country is pizza originally from?", "Italy", "USA", "Greece", "France"],
  ["Kimchi is a dish from?", "Korea", "Japan", "Thailand", "China"],
  ["What is the main ingredient in hummus?", "Chickpeas", "Lentils", "Beans", "Yoghurt"],
  ["Which fruit has its seeds on the outside?", "Strawberry", "Raspberry", "Kiwi", "Fig"],
  ["Pad thai is a dish of?", "Noodles", "Rice", "Bread", "Soup"],
  ["Which drink is made from fermented tea?", "Kombucha", "Kefir", "Cider", "Lassi"],
  ["What colour is a ripe banana usually?", "Yellow", "Red", "Purple", "Blue"],
  ["Croissants are most associated with?", "France", "Germany", "Belgium", "Austria only"],
  ["What is the main ingredient of rendang's rich sauce?", "Coconut milk and spices", "Tomato", "Cheese", "Vinegar"],
  ["Satay is usually served with a sauce made of?", "Peanuts", "Mango", "Garlic only", "Mayonnaise"],
  ["Which vegetable makes people cry when cut?", "Onion", "Carrot", "Cabbage", "Potato"],
  ["Popcorn is made from?", "Corn kernels", "Rice", "Wheat", "Barley"],
  ["What is the largest mammal?", "Blue whale", "Elephant", "Giraffe", "Orca"],
  ["What is the fastest land animal?", "Cheetah", "Lion", "Horse", "Pronghorn"],
  ["Which bird is a symbol of peace?", "Dove", "Eagle", "Owl", "Swan"],
  ["How many hearts does an octopus have?", "3", "1", "2", "8"],
  ["Which animal is known as the 'ship of the desert'?", "Camel", "Horse", "Donkey", "Llama"],
  ["What do pandas mostly eat?", "Bamboo", "Fish", "Fruit", "Insects"],
  ["Which animal can change colour to blend in?", "Chameleon", "Iguana", "Gecko only", "Frog"],
  ["A baby cat is called a?", "Kitten", "Cub", "Pup", "Kit-cat"],
  ["Orangutans live naturally in Borneo and…", "Sumatra", "Java", "Madagascar", "Sri Lanka"],
  ["Which is the tallest animal?", "Giraffe", "Elephant", "Ostrich", "Moose"],
  ["Which mammal can truly fly?", "Bat", "Flying squirrel", "Sugar glider", "Colugo"],
  ["What is a group of lions called?", "Pride", "Pack", "Herd", "Flock"],
  ["Which sea creature has eight arms?", "Octopus", "Squid only", "Starfish", "Jellyfish"],
  ["Penguins live mostly in the…", "Southern Hemisphere", "Arctic", "Sahara", "Himalayas"],
  ["What is a baby kangaroo called?", "Joey", "Kid", "Calf", "Pup"],
  ["Which animal sleeps standing up?", "Horse", "Cat", "Dog", "Rabbit"],
  ["How many legs does an insect have?", "6", "8", "4", "10"],
  ["Which bird lays the largest eggs?", "Ostrich", "Emu", "Eagle", "Albatross"],
  ["The leatherback turtle nests on beaches in which Malaysian state?", "Terengganu", "Perlis", "Selangor", "Kedah"],
  ["How many minutes are in an hour?", "60", "100", "30", "90"],
  ["How many days are in a leap year?", "366", "365", "364", "360"],
  ["What is 7 × 8?", "56", "54", "64", "48"],
  ["How many sides does a hexagon have?", "6", "5", "7", "8"],
  ["What is the square root of 81?", "9", "8", "7", "11"],
  ["Which number is a prime?", "13", "15", "21", "27"],
  ["How many players are on a football (soccer) team on the field?", "11", "10", "9", "12"],
  ["In badminton, what do players hit?", "Shuttlecock", "Ball", "Puck", "Disc"],
  ["How often are the Summer Olympics held?", "Every 4 years", "Every year", "Every 2 years", "Every 5 years"],
  ["Which sport uses the terms 'love' and 'deuce'?", "Tennis", "Golf", "Cricket", "Rugby"],
  ["How many colours are in a rainbow?", "7", "6", "5", "8"],
  ["Which instrument has 88 keys?", "Piano", "Guitar", "Violin", "Flute"],
  ["Who painted the Mona Lisa?", "Leonardo da Vinci", "Picasso", "Van Gogh", "Michelangelo"],
  ["Which famous scientist developed the theory of relativity?", "Albert Einstein", "Isaac Newton", "Marie Curie", "Galileo"],
  ["What colour do you get by mixing blue and yellow?", "Green", "Purple", "Orange", "Brown"],
  ["Which shape has three sides?", "Triangle", "Square", "Circle", "Pentagon"],
  ["What is the main language of Malaysia?", "Malay", "English", "Tamil", "Mandarin"],
  ["Which festival is known as the Festival of Lights?", "Deepavali", "Hari Raya", "Chinese New Year", "Thaipusam"],
  ["Ang pao (red packets) are given during which festival?", "Chinese New Year", "Christmas", "Deepavali", "Hari Raya Haji"],
  ["Ketupat is especially popular during?", "Hari Raya Aidilfitri", "Christmas", "Wesak Day", "Gawai"],
  ["The Gawai festival is celebrated mainly in?", "Sarawak", "Kelantan", "Melaka", "Johor"],
  ["How many states does Malaysia have?", "13", "11", "14", "9"],
  ["What is the tallest twin tower building pair in the world?", "Petronas Towers", "Willis Tower", "Taipei 101", "Shard"],
  ["Which Malaysian island group is famous for its duty-free status and eagles?", "Langkawi", "Perhentian", "Pangkor", "Tioman"],
  ["Cameron Highlands is famous for…", "Tea plantations", "Desert dunes", "Snow", "Volcanoes"],
  ["What is the longest river in Malaysia?", "Rajang River", "Klang River", "Pahang River", "Kinabatangan River"],
  ["Which is the world's largest flower, found in Malaysia?", "Rafflesia", "Sunflower", "Corpse lily only in Peru", "Lotus"],
  ["What do you call a word that reads the same backwards, like 'kayak'?", "Palindrome", "Anagram", "Acronym", "Homonym"],
  ["Which month has the fewest days?", "February", "April", "June", "November"],
  ["How many hours are in a day?", "24", "12", "20", "36"],
  ["Which is the coldest continent?", "Antarctica", "Europe", "Asia", "North America"],
];

const letters = (w) => String(w || "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 20);
export function scrambleWord(w, r = Math.random) {
  for (let k = 0; k < 20; k++) { const m = shuffle([...w], r).join(""); if (m !== w) return m; }
  return [...w].reverse().join("");
}

/** Ten questions of either kind. */
export function questions(kind, r = Math.random) {
  if (kind === "scramble") return shuffle(WORDS, r).slice(0, ROUNDS).map((word) => ({ word, mix: scrambleWord(word, r) }));
  return shuffle(TRIVIA, r).slice(0, ROUNDS).map(([q, right, ...wrong]) => {
    const opts = shuffle([right, ...wrong], r);
    return { q, opts, a: opts.indexOf(right) };
  });
}
export const isRight = (kind, q, ans) => (kind === "scramble" ? ans === q.word : ans === q.a);

export function makeQuiz(kind) {
  const init = (n, first = 0, r = Math.random) => ({ kind, qs: questions(kind, r), i: 0, answers: [null, null], hist: [], pts: [0, 0] });
  const result = (s) => (s.i < s.qs.length ? null : { winner: s.pts[0] === s.pts[1] ? null : s.pts[0] > s.pts[1] ? 0 : 1 });
  const canAct = (s, seat) => !result(s) && (seat === 0 || seat === 1) && s.answers[seat] === null;
  // a move: { answer } (typed word, or option index) or { skip: true } (time ran out)
  function apply(s, mv, seat) {
    if (!mv || !canAct(s, seat)) return null;
    let ans;
    if (mv.skip) ans = kind === "scramble" ? "" : -1;
    else if (kind === "scramble") { ans = letters(mv.answer); if (!ans) return null; }
    else { ans = mv.answer; if (!Number.isInteger(ans) || ans < 0 || ans >= s.qs[s.i].opts.length) return null; }
    const answers = [...s.answers]; answers[seat] = ans;
    if (answers.some((a) => a === null)) return { ...s, answers };
    const q = s.qs[s.i], right = answers.map((a) => isRight(kind, q, a));
    const pts = s.pts.map((p, k) => p + (right[k] ? 1 : 0));
    return { ...s, i: s.i + 1, answers: [null, null], pts, hist: [...s.hist, { answers, right }] };
  }
  const ACC = { easy: 0.45, medium: 0.7, hard: 0.92 };
  function bot(s, seat, level, r = Math.random) {
    const q = s.qs[s.i];
    const right = r() < (ACC[level] ?? 0.7);
    if (kind === "scramble") return right ? { answer: q.word } : r() < 0.5 ? { skip: true } : { answer: scrambleWord(q.word, r) };
    if (right) return { answer: q.a };
    const wrong = q.opts.map((_, i) => i).filter((i) => i !== q.a);
    return { answer: wrong[Math.floor(r() * wrong.length)] };
  }
  return { init, turn: () => null, canAct, apply, result, bot };
}
