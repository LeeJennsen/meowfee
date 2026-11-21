// Built-in content: themes, moods, foods, exercises, questions, prompts.

// [key, name, accent, second accent, paper, group]. The first one is the default.
export const THEMES = [
  ["muji", "Muji café", "#d8c3a5", "#b8946b", "#f6f3ee", "pastel"],
  ["kinari", "Kinari", "#d4a5ae", "#a7bca0", "#f5f3ef", "pastel"], ["sakuramochi", "Sakura mochi", "#e8a3b5", "#b9c9a2", "#fbf4f5", "pastel"],
  ["yomogi", "Yomogi", "#9cbf8f", "#e3b5a4", "#f2f5ef", "pastel"], ["sora", "Sora", "#9dbbd8", "#f0c6b5", "#f1f5f8", "pastel"],
  ["yuzu", "Yuzu", "#e0cb74", "#a9c2b0", "#f8f6ec", "pastel"], ["fuji", "Fuji", "#b9a6d9", "#e9b6c3", "#f5f3f8", "pastel"],
  ["momo", "Momo", "#f0b49b", "#a9c4c7", "#fbf5f1", "pastel"], ["hinoki", "Hinoki", "#c2ad86", "#9fb79c", "#f3f1eb", "pastel"],
  ["kumo", "Kumo", "#a9b2c3", "#d8b4bd", "#f3f4f6", "pastel"], ["ajisai", "Ajisai", "#9ea7dd", "#d2a8d6", "#f3f3f9", "pastel"],
  ["umi", "Umi", "#8fc1b5", "#f2c3a6", "#f0f6f5", "pastel"], ["hakka", "Hakka", "#a3d1b3", "#c9b3e0", "#f2f8f4", "pastel"],
  ["kuri", "Kuri", "#c39b84", "#a8b8a0", "#f6f2ee", "pastel"],
  ["strawberry", "Strawberry milk", "#f0679a", "#e8a25e", "#fff6f8", "cafe"], ["sakura", "Sakura", "#f58fb3", "#b28ee0", "#fff7fb", "cafe"],
  ["peach", "Peach soda", "#ff8a7a", "#ffb74d", "#fff8f4", "cafe"], ["matcha", "Matcha latte", "#6fb886", "#f0679a", "#f8fbf5", "cafe"],
  ["blueberry", "Blueberry", "#7c9cf0", "#f0679a", "#f7f8ff", "cafe"], ["mocha", "Mocha", "#c08562", "#f0679a", "#fbf6f2", "cafe"],
];

export const NUDGES = [
  ["❤️", "Love you"], ["🤗", "Hug"], ["😘", "Kiss"], ["💭", "Thinking of you"],
  ["🥺", "Miss you"], ["☕", "Coffee?"], ["🍜", "Hungry"], ["🌙", "Good night"],
];

export const STATUSES = [
  ["💼", "Working"], ["📚", "Studying"], ["🚗", "Driving"], ["🍳", "Cooking"], ["🍽️", "Eating"],
  ["🏋️", "Working out"], ["🛍️", "Shopping"], ["🎮", "Gaming"], ["📺", "Watching"], ["😴", "Sleeping"],
  ["🚿", "Showering"], ["👯", "With friends"], ["✈️", "Travelling"], ["🤒", "Not feeling well"], ["🔕", "Busy — text later"],
];

export const MOODS = [
  ["🤩", "Amazing", 5], ["😊", "Good", 4], ["😐", "Okay", 3], ["😔", "Down", 2], ["😢", "Sad", 1],
  ["😡", "Angry", 1], ["😰", "Anxious", 2], ["😴", "Tired", 2], ["🥰", "Loved", 5], ["🤒", "Sick", 1],
];

export const EXPENSE_CATS = [
  ["🍔", "Food"], ["🛒", "Groceries"], ["🏠", "Rent"], ["💡", "Bills"], ["🚌", "Transport"], ["🎬", "Fun"],
  ["🛍️", "Shopping"], ["💊", "Health"], ["✈️", "Travel"], ["🎁", "Gifts"], ["💕", "Dates"], ["📦", "Other"],
];
export const INCOME_CATS = [["💰", "Salary"], ["💸", "Side income"], ["🎁", "Gift"], ["↩️", "Refund"], ["📦", "Other"]];

export const EVENT_COLORS = ["#f0679a", "#e8a25e", "#6fb886", "#7c9cf0", "#b28ee0", "#8b5e4a"];

// kcal per serving. [name, serving, kcal, protein g, carbs g, fat g]
export const FOODS = [
  ["Apple", "1 medium", 95, 0.5, 25, 0.3], ["Banana", "1 medium", 105, 1.3, 27, 0.4], ["Orange", "1 medium", 62, 1.2, 15, 0.2],
  ["Grapes", "1 cup", 104, 1.1, 27, 0.2], ["Strawberries", "1 cup", 49, 1, 12, 0.5], ["Avocado", "½ fruit", 120, 1.5, 6, 11],
  ["Mango", "1 cup", 99, 1.4, 25, 0.6], ["Watermelon", "1 cup", 46, 0.9, 12, 0.2],
  ["White rice", "1 cup cooked", 205, 4.3, 45, 0.4], ["Brown rice", "1 cup cooked", 216, 5, 45, 1.8], ["Fried rice", "1 plate", 520, 12, 70, 20],
  ["Nasi lemak", "1 plate", 644, 18, 80, 28], ["Chicken rice", "1 plate", 607, 30, 75, 20], ["Bread (white)", "1 slice", 79, 2.7, 15, 1],
  ["Wholemeal bread", "1 slice", 81, 4, 14, 1.1], ["Oatmeal", "1 cup cooked", 158, 6, 27, 3.2], ["Pasta", "1 cup cooked", 221, 8, 43, 1.3],
  ["Noodles (fried)", "1 plate", 550, 13, 75, 22], ["Instant noodles", "1 pack", 380, 8, 52, 14], ["Potato (baked)", "1 medium", 161, 4.3, 37, 0.2],
  ["French fries", "medium", 365, 4, 48, 17], ["Egg (boiled)", "1 large", 78, 6, 0.6, 5], ["Egg (fried)", "1 large", 90, 6, 0.4, 7],
  ["Chicken breast", "100 g", 165, 31, 0, 3.6], ["Fried chicken", "1 piece", 320, 22, 11, 20], ["Beef steak", "150 g", 375, 39, 0, 24],
  ["Salmon", "100 g", 208, 20, 0, 13], ["Tuna (canned)", "100 g", 116, 26, 0, 1], ["Tofu", "100 g", 76, 8, 1.9, 4.8],
  ["Prawns", "100 g", 99, 24, 0.2, 0.3], ["Pork chop", "150 g", 340, 38, 0, 20], ["Sausage", "1 link", 180, 7, 2, 16],
  ["Milk", "1 cup", 122, 8, 12, 4.8], ["Greek yogurt", "170 g", 100, 17, 6, 0.7], ["Cheese", "1 slice", 113, 7, 0.4, 9],
  ["Almonds", "28 g", 164, 6, 6, 14], ["Peanut butter", "2 tbsp", 188, 8, 6, 16], ["Salad (no dressing)", "1 bowl", 35, 2, 7, 0.3],
  ["Broccoli", "1 cup", 31, 2.5, 6, 0.3], ["Pizza", "1 slice", 285, 12, 36, 10], ["Burger", "1", 540, 25, 40, 29],
  ["Sandwich", "1", 350, 17, 40, 12], ["Sushi", "6 pieces", 300, 12, 50, 5], ["Dumplings", "6 pieces", 330, 14, 36, 14],
  ["Ramen", "1 bowl", 450, 18, 60, 15], ["Burrito", "1", 650, 28, 75, 25], ["Chocolate", "1 bar (45 g)", 235, 3, 26, 13],
  ["Ice cream", "1 scoop", 137, 2.3, 16, 7], ["Cake", "1 slice", 350, 4, 50, 15], ["Cookies", "2", 160, 2, 22, 8],
  ["Chips / crisps", "1 small bag", 150, 2, 15, 10], ["Coffee (black)", "1 cup", 2, 0.3, 0, 0], ["Latte", "1 medium", 190, 10, 18, 7],
  ["Bubble tea", "1 medium", 350, 2, 70, 7], ["Soft drink", "1 can", 140, 0, 39, 0], ["Orange juice", "1 cup", 112, 1.7, 26, 0.5],
  ["Beer", "1 can", 153, 1.6, 13, 0], ["Wine", "1 glass", 125, 0.1, 4, 0], ["Protein shake", "1 scoop", 120, 24, 3, 1.5],
  ["Roti canai", "1 piece", 300, 6, 40, 12], ["Satay", "5 sticks", 350, 25, 10, 22], ["Curry chicken", "1 bowl", 400, 28, 12, 26],
  // Malaysian favourites: typical published estimates for a usual serving (portions and recipes vary a lot).
  ["Mee goreng mamak", "1 plate", 660, 19, 80, 29], ["Char kuey teow", "1 plate", 744, 23, 76, 38], ["Curry laksa", "1 bowl", 590, 23, 50, 33],
  ["Asam laksa", "1 bowl", 436, 21, 70, 7], ["Nasi goreng kampung", "1 plate", 640, 19, 88, 23], ["Nasi kandar", "1 plate", 900, 35, 100, 38],
  ["Nasi campur (1 meat, 2 veg)", "1 plate", 650, 28, 85, 22], ["Mee rebus", "1 bowl", 556, 20, 80, 17], ["Wantan mee (dry)", "1 plate", 409, 17, 56, 13],
  ["Kuey teow soup", "1 bowl", 360, 17, 50, 10], ["Bak kut teh (no rice)", "1 bowl", 400, 32, 12, 25], ["Nasi briyani with chicken", "1 plate", 800, 32, 95, 32],
  ["Roti telur", "1 piece", 390, 11, 42, 19], ["Thosai", "1 piece", 175, 4, 30, 4], ["Capati", "1 piece", 190, 5, 30, 6],
  ["Hokkien mee", "1 plate", 620, 21, 75, 26], ["Nasi ayam penyet", "1 plate", 800, 38, 85, 34], ["Soto ayam", "1 bowl", 300, 22, 30, 10],
  ["Lontong", "1 bowl", 450, 13, 60, 18], ["Yong tau foo (soup, 6 pcs)", "1 bowl", 360, 24, 30, 14], ["Chee cheong fun", "1 plate", 300, 7, 48, 9],
  ["Popiah", "1 roll", 190, 6, 26, 7], ["Siew mai", "4 pieces", 260, 15, 10, 17], ["Curry puff", "1 piece", 245, 4, 25, 14],
  ["Pisang goreng", "2 pieces", 260, 2, 38, 12], ["Kuih (assorted)", "1 piece", 130, 2, 22, 4], ["Cendol", "1 bowl", 380, 3, 62, 14],
  ["Ais kacang (ABC)", "1 bowl", 300, 4, 65, 3], ["Teh tarik", "1 cup", 200, 4, 30, 7], ["Teh O ais", "1 glass", 85, 0, 21, 0],
  ["Kopi O", "1 cup", 60, 0, 15, 0], ["Milo ais", "1 glass", 220, 6, 34, 6], ["Sirap bandung", "1 glass", 230, 3, 46, 4],

  // Malaysian & regional dishes (typical portions; approximate, adjust when adding)
  ["Nasi goreng pattaya", "1 plate", 720, 24, 82, 32], ["Nasi kerabu", "1 plate", 600, 25, 85, 18], ["Nasi dagang", "1 plate", 680, 22, 90, 25],
  ["Nasi tomato", "1 plate", 450, 9, 80, 10], ["Nasi campur (2 veg + 1 meat)", "1 plate", 650, 25, 85, 23], ["Chicken briyani", "1 plate", 700, 30, 85, 26],
  ["Claypot chicken rice", "1 pot", 650, 28, 85, 22], ["Hokkien mee (KL)", "1 plate", 580, 20, 70, 24], ["Pan mee (soup)", "1 bowl", 475, 20, 65, 15],
  ["Mee bandung", "1 bowl", 520, 25, 65, 18], ["Mee kari", "1 bowl", 560, 20, 60, 26], ["Mee soto", "1 bowl", 420, 22, 55, 12],
  ["Bihun goreng", "1 plate", 450, 12, 70, 14], ["Har gow", "3 pcs", 130, 6, 18, 4], ["Siu mai", "3 pcs", 180, 10, 10, 11],
  ["Char siu bao", "1 piece", 220, 8, 32, 7], ["Roti john", "1 piece", 600, 25, 60, 28], ["Murtabak", "1 serving", 600, 25, 55, 31],
  ["Masala dosa", "1 piece", 390, 7, 55, 16], ["Idli", "2 pcs", 160, 5, 33, 1], ["Chapati", "1 piece", 120, 3.5, 20, 3.5],
  ["Naan (plain)", "1 piece", 300, 9, 50, 7], ["Garlic naan", "1 piece", 330, 9, 52, 9], ["Tandoori chicken", "1 leg", 260, 28, 4, 15],
  ["Dhal curry", "1 bowl", 200, 10, 25, 7], ["Satay ayam", "10 sticks", 380, 35, 8, 23], ["Satay sauce", "3 tbsp", 150, 5, 8, 11],
  ["Rendang ayam", "1 serving", 280, 22, 6, 19], ["Beef rendang", "1 serving", 340, 24, 6, 24], ["Ayam goreng berempah", "1 piece", 330, 24, 9, 22],
  ["Ikan bakar", "1 serving", 250, 30, 3, 13], ["Asam pedas ikan", "1 serving", 220, 25, 8, 10], ["Sambal sotong", "1 serving", 200, 18, 8, 11],
  ["Kangkung belacan", "1 serving", 120, 3, 8, 9], ["Sup tulang", "1 bowl", 300, 25, 5, 20], ["Bubur ayam", "1 bowl", 240, 14, 35, 5],
  ["Popiah (fresh)", "1 roll", 190, 6, 28, 6], ["Rojak buah", "1 plate", 260, 4, 45, 8], ["Pasembur", "1 plate", 450, 15, 45, 23],
  ["Ramly burger", "1 piece", 450, 18, 40, 24], ["Keropok lekor", "5 pcs", 230, 8, 30, 9], ["Apam balik", "1 piece", 280, 6, 40, 11],
  ["Kuih lapis", "1 piece", 120, 1, 22, 3.5], ["Onde-onde", "3 pcs", 150, 1.5, 30, 3], ["Kuih seri muka", "1 piece", 180, 3, 30, 6],
  ["Lemang", "2 pcs", 280, 5, 45, 9], ["Ketupat", "3 pcs", 150, 3, 33, 0.5], ["Kaya toast", "2 slices", 300, 6, 40, 13],
  ["Half-boiled eggs", "2 eggs", 150, 12, 1, 10], ["Tau fu fah", "1 bowl", 150, 7, 25, 3], ["Durian", "4 seeds", 360, 4, 66, 13],
  ["Kopi (with condensed milk)", "1 cup", 120, 2, 20, 3.5], ["Kopi O (sweet)", "1 cup", 45, 0, 11, 0], ["Milo (kopitiam)", "1 glass", 180, 5, 30, 5],
  ["Teh O ais limau", "1 glass", 90, 0, 23, 0], ["Barley drink", "1 glass", 110, 1, 27, 0], ["Teh C", "1 cup", 100, 3, 15, 3],
];

// MET values → kcal/min ≈ MET × 3.5 × kg / 200
export const EXERCISES = [
  ["🚶", "Walking", 3.5], ["🏃", "Running", 9.8], ["🚴", "Cycling", 7.5], ["🏊", "Swimming", 7], ["🏋️", "Weights", 5],
  ["🧘", "Yoga", 2.5], ["🤸", "HIIT", 8], ["💃", "Dancing", 5.5], ["🧗", "Climbing", 8], ["🏸", "Badminton", 5.5],
  ["⚽", "Football", 7], ["🏀", "Basketball", 6.5], ["🎾", "Tennis", 7.3], ["🥾", "Hiking", 6], ["🪢", "Skipping", 11],
  ["🧹", "Housework", 3.3], ["🚣", "Rowing", 7], ["🥅", "Futsal", 7], ["🥋", "Martial arts", 5.3],
  ["🤍", "Pilates", 3], ["🙆", "Stretching", 2.3], ["🤾", "Other sport", 6],
];

export const DAILY_QUESTIONS = [
  "What's a small thing I do that makes you happy?", "Where would you go if we could fly anywhere tomorrow?",
  "What's your favourite memory of us so far?", "What song reminds you of me?", "What's something you want us to try together?",
  "What made you smile today?", "What's one thing you're proud of this week?", "What's your ideal lazy Sunday with me?",
  "If we had a theme song, what would it be?", "What's a habit of mine you secretly love?", "What's your dream home like?",
  "What's one thing you'd like to learn this year?", "What's the best meal we've had together?", "When did you first know you liked me?",
  "What's a movie we should watch together next?", "Which of our dates was the most fun?", "What do you want to do on our next holiday?",
  "What's something that's been on your mind lately?", "How can I support you better this week?", "What's a goal we should set together?",
  "What's your love language?", "What's a tradition you'd like us to start?", "What would your perfect day look like?",
  "What's something new you learned recently?", "What are you most grateful for today?", "What's your comfort food?",
  "If we opened a café, what would we call it?", "What's a skill you think I'd be great at?", "Which fictional couple are we most like?",
  "What's one thing you want to do before next year?", "What's your favourite photo of us?", "What's a compliment you've never told me?",
  "Morning person or night owl — and why?", "What's the bravest thing you've done?", "If you could relive one day, which one?",
  "What's your favourite way to spend money?", "What's a place you'd love to show me?", "What do you dream about most often?",
  "What's something you wish more people knew about you?", "Which season suits us best?", "What's a silly fear you have?",
  "What's the best gift you ever received?", "What would you name our pet?", "What's a song you can't stop playing?",
  "What's your favourite thing about our relationship?", "What should we cook together this week?", "What made you laugh the hardest recently?",
  "What's a small luxury you love?", "Where do you see us in five years?", "What's one way we could make our weekends better?",
];

export const WOULD_YOU_RATHER = [
  ["Beach holiday", "Mountain cabin"], ["Breakfast in bed", "Dinner by candlelight"], ["Read each other's minds", "Teleport to each other"],
  ["Live in the city", "Live in the countryside"], ["Movie night in", "Night out dancing"], ["Have a dog", "Have a cat"],
  ["Travel the world for a year", "Buy a dream home"], ["Cook together", "Order in"], ["Sunrise date", "Sunset date"],
  ["Road trip", "Plane trip"], ["Big wedding", "Tiny elopement"], ["Always hot", "Always cold"], ["Coffee", "Tea"],
  ["Live without music", "Live without movies"], ["Know the future", "Change the past"], ["Rainy day in", "Sunny day out"],
  ["Matching outfits", "Matching tattoos"], ["Camping", "Glamping"], ["Sweet snacks", "Salty snacks"],
  ["Surprise party", "Quiet dinner"], ["Be famous", "Be rich"], ["Theme park", "Museum"], ["Morning cuddles", "Midnight talks"],
  ["Handwritten letters", "Voice notes"], ["Karaoke night", "Board game night"], ["Snow holiday", "Tropical island"],
  ["Fly", "Be invisible"], ["Never use social media", "Never watch TV"], ["Spicy food", "No spicy food ever"], ["Pizza forever", "Sushi forever"],
];

export const MEMORY_EMOJI = ["🍓", "🌸", "🐶", "🐱", "🌙", "⭐", "🍩", "🎈", "🦄", "🍕", "🌈", "🐼", "🎵", "🍦", "🌻", "🐧"];

// "Open when…" letter prompts
export const LETTER_PROMPTS = [
  "Open when you miss me", "Open when you can't sleep", "Open when you're having a bad day", "Open when you need a laugh",
  "Open on our anniversary", "Open when you're proud of yourself", "Open when we've had a fight", "Open on your birthday",
];

export const DATE_IDEAS = [
  "Picnic in the park 🧺", "Cook a new recipe together 🍝", "Stargazing night 🌌", "Build a blanket fort and watch movies 🎬",
  "Try a new café ☕", "Sunrise walk 🌅", "Game night 🎲", "Visit a museum 🖼️", "Karaoke 🎤", "Bake cookies 🍪",
  "Bike ride 🚲", "Thrift-shop challenge 👗", "Go to a night market 🏮", "Paint each other 🎨", "Beach day 🏖️",
  "Write love letters and swap 💌", "Spa night at home 🛁", "Take a dance class 💃", "Go bowling 🎳", "Plan a dream trip 🗺️",
];
