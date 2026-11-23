// core/i18n — Meowfee in 简体中文 (zh) and Bahasa Melayu (ms).
// Interface text is written in English throughout the app; this swaps known
// strings for the chosen language as screens appear (text, placeholders, button
// labels). It never touches what people write: messages, notes, names.
// Add a string: put its exact English text below with "zh" and "ms".
// Tool screens dropped the emoji in their headings, buttons and notes (icons follow the
// chosen icon style now), so each "🎯 Goals" / "All square ✨" also counts without it.
const EDGE_L = /^[^\p{L}\p{N}{"“‘'(¿¡]+\s*/u, EDGE_R = /\s*[^\p{L}\p{N}}"”’').!?:,…%]+$/u;
function plainToo(dict) {
  for (const [en, tr] of Object.entries(dict)) {
    for (const re of [EDGE_L, EDGE_R]) {
      const k = en.replace(re, "");
      if (k !== en && /\p{L}/u.test(k) && !(k in dict)) dict[k] = tr.map((t) => t.replace(re, ""));
    }
  }
  return dict;
}
// The kit file only fills gaps: an existing translation of the same text wins.
import { flushPrefs } from "./prefsync.js";
const KEY = "meowfee.lang";
export const LANGS = [["en", "English"], ["zh", "简体中文"], ["ms", "Bahasa Melayu"]];
export function lang() { try { return localStorage.getItem(KEY) || "en"; } catch { return "en"; } }

// The translation tables (about 600 KB) load only when the app isn't in English, starting the
// moment this file loads; the app waits for them before its first screen (app.js), so there's
// no flash of English. Changing the language reloads the page (setLang), so this happens once.
const PACKS = ["./i18n-nav.js", "./i18n-tools.js", "./i18n-community.js", "./i18n-kit.js", "./i18n-data.js",
  "./i18n-auth.js", "./i18n-look.js", "./i18n-period.js", "./i18n-solo.js", "./i18n-pet.js"];   // earlier ones lose to later
let TEXT = {}, GEN_PATTERNS = {};
export const i18nReady = lang() === "en" ? Promise.resolve() : Promise.all(PACKS.map((p) => import(p))).then((mods) => {
  // The kit file only fills gaps: an existing translation of the same text wins.
  TEXT = plainToo(Object.assign({}, ...mods.map((m) => m.TEXT || {})));
  GEN_PATTERNS = plainToo(Object.assign({}, ...mods.map((m) => m.PATTERNS || {})));
  build();
}).catch((e) => { console.error(e); });   // no tables: the app still opens, in English

// [English, 中文, Melayu]
const T = [
  // menu & places
  ["Home", "首页", "Utama"], ["Chat", "聊天", "Sembang"], ["Map", "地图", "Peta"], ["Life", "生活", "Kehidupan"], ["Play", "游戏", "Main"],
  ["Settings", "设置", "Tetapan"], ["Search", "搜索", "Cari"], ["What's new", "最新动态", "Terkini"], ["Menu", "菜单", "Menu"],
  ["Collapse menu", "收起菜单", "Kecilkan menu"], ["Finance", "财务", "Kewangan"], ["Fees & charges", "费用与收费", "Yuran & caj"], ["Bills & subscriptions", "账单和订阅", "Bil & langganan"], ["Bills & subs", "账单订阅", "Bil & langganan"], ["Us", "我们", "Kita"], ["Together", "一起", "Bersama"], ["Body", "身体", "Badan"],
  ["Words & feelings", "文字与心情", "Kata & perasaan"],
  // life tools
  ["Our story", "我们的故事", "Kisah kita"], ["Insights", "数据洞察", "Wawasan"], ["Calendar", "日历", "Kalendar"], ["Money", "理财", "Kewangan"],
  ["Food", "饮食", "Makanan"], ["Exercise", "运动", "Senaman"], ["Sleep", "睡眠", "Tidur"], ["Water", "喝水", "Air"], ["Weight", "体重", "Berat badan"],
  ["Diary", "日记", "Diari"], ["Memos", "便签", "Memo"], ["Lists", "清单", "Senarai"], ["Photos", "相册", "Foto"], ["Moods", "心情", "Mood"],
  ["Countdowns", "倒数日", "Kira detik"], ["Letters", "情书", "Surat"], ["Habits", "习惯", "Tabiat"], ["Wishlist", "心愿单", "Senarai hajat"],
  ["Days together, milestones, your timeline", "在一起的日子、里程碑和时间线", "Hari bersama, detik penting, garis masa"],
  ["The two of you in numbers", "用数字看你们俩", "Anda berdua dalam angka"],
  ["Plans, reminders, free time together", "计划、提醒、共同空闲时间", "Rancangan, peringatan, masa lapang bersama"],
  ["Meals & calories", "餐食与卡路里", "Hidangan & kalori"], ["Workouts & timer", "锻炼与计时", "Senaman & pemasa"],
  ["Bedtime & sleep quality", "就寝时间与睡眠质量", "Waktu tidur & kualiti tidur"], ["Drinks, goal, pace & streak", "饮品、目标、进度与连续天数", "Minuman, sasaran, rentak & rekod"],
  ["Body weight & BMI", "体重与 BMI", "Berat badan & BMI"], ["Private or shared entries", "私密或共享的日记", "Catatan peribadi atau dikongsi"],
  ["Sticky notes for both", "两人共用的便签", "Nota lekat untuk berdua"], ["Shopping, to-do, bucket list", "购物、待办、愿望清单", "Beli-belah, tugasan, senarai impian"],
  ["Your shared album", "你们的共享相册", "Album kongsi anda"], ["How you've both felt", "你们俩的心情", "Perasaan anda berdua"],
  ["Days until…", "距离……还有几天", "Hari lagi sehingga…"], ["“Open when…” notes", "“……时打开”的信", "Nota “Buka bila…”"],
  ["Build streaks together", "一起坚持打卡", "Bina rekod bersama"], ["Gift ideas for each other", "给彼此的礼物灵感", "Idea hadiah untuk satu sama lain"],
  ["Find a tool", "查找工具", "Cari alat"], ["Pinned", "已置顶", "Disematkan"],
  ["Every day", "日常", "Setiap hari"], ["Weather", "天气", "Cuaca"], ["Outfit", "今日穿搭", "Pakaian"], ["Alarms", "闹钟", "Penggera"],
  ["Live forecast for you and your partner", "你和另一半的实时天气", "Ramalan cuaca langsung untuk anda dan pasangan"],
  ["What to wear today, from the weather", "根据天气推荐今日穿搭", "Apa nak pakai hari ini, ikut cuaca"],
  ["Wake-up and reminder alarms with snooze", "起床与提醒闹钟，可稍后提醒", "Penggera bangun dan peringatan dengan tunda"],
  ["Your weather", "你的天气", "Cuaca anda"], ["👗 What to wear today", "👗 今天穿什么", "👗 Apa nak pakai hari ini"], ["🔀 Shuffle", "🔀 换一套", "🔀 Rombak"],
  ["👍 Wear this", "👍 就穿这个", "👍 Pakai ini"], ["Recently worn", "最近穿过", "Baru dipakai"], ["New alarm", "新闹钟", "Penggera baru"], ["Edit alarm", "编辑闹钟", "Sunting penggera"],
  ["Save alarm", "保存闹钟", "Simpan penggera"], ["Delete alarm", "删除闹钟", "Padam penggera"], ["💡 What helps", "💡 实用建议", "💡 Apa yang membantu"],
  ["💡 Habit ideas", "💡 习惯建议", "💡 Idea tabiat"], ["😴 Last night, detected", "😴 检测到的昨晚睡眠", "😴 Tidur semalam, dikesan"], ["Adjust times", "调整时间", "Laraskan masa"],
  ["Not a night", "不是睡眠", "Bukan tidur"], ["Add all to this day", "全部添加到这一天", "Tambah semua ke hari ini"],
  // games
  ["Tic-tac-toe", "井字棋", "Tic-tac-toe"], ["Connect Four", "四子棋", "Empat Sebaris"], ["Draw together", "一起画画", "Lukis bersama"],
  ["Memory match", "记忆配对", "Padanan memori"], ["Would you rather", "你更愿意", "Lebih suka mana"], ["Talk cards", "聊天卡片", "Kad sembang"],
  ["Rock paper scissors", "石头剪刀布", "Batu kertas gunting"], ["Guess my word", "猜我的词", "Teka perkataan saya"],
  ["New game", "新游戏", "Permainan baru"], ["Next round", "下一轮", "Pusingan seterusnya"], ["📨 Invite", "📨 邀请", "📨 Jemput"],
  ["It's a draw 🤝", "平局 🤝", "Seri 🤝"], ["You win! 🎉", "你赢了！🎉", "Anda menang! 🎉"], ["You win this round! 🎉", "这一轮你赢了！🎉", "Anda menang pusingan ini! 🎉"],
  ["Same pick: a draw 🤝", "出的一样：平局 🤝", "Pilihan sama: seri 🤝"], ["Guess a letter", "猜一个字母", "Teka satu huruf"], ["Out of hearts", "爱心用完了", "Hati sudah habis"],
  ["You got it! 🎉", "猜对了！🎉", "Betul! 🎉"], ["Start the round", "开始这一轮", "Mulakan pusingan"],
  ["Choose a secret word for them to guess", "选一个秘密词让对方猜", "Pilih perkataan rahsia untuk diteka"],
  // home
  ["Today's question", "今日问题", "Soalan hari ini"], ["Answer", "回答", "Jawab"], ["Your answer", "你的回答", "Jawapan anda"],
  ["Share answer", "分享回答", "Kongsi jawapan"], ["Answers stay hidden until you've both replied.", "两人都回答后才会显示答案。", "Jawapan disembunyikan sehingga kedua-dua anda menjawab."],
  ["Coming up", "即将到来", "Akan datang"], ["Your day in numbers", "今天的数据", "Hari anda dalam angka"], ["Tool shortcuts", "工具快捷方式", "Pintasan alat"],
  ["Date idea", "约会灵感", "Idea janji temu"], ["Your mood today", "你今天的心情", "Mood anda hari ini"], ["Check in today", "今天打卡", "Daftar masuk hari ini"],
  ["Online", "在线", "Dalam talian"], ["In Meowfee right now", "正在使用 Meowfee", "Sedang dalam Meowfee"], ["Hasn't been online yet", "还没上线过", "Belum pernah dalam talian"],
  ["Last seen hidden", "已隐藏最后上线时间", "Kali terakhir dilihat disembunyikan"], ["Not shared", "未分享", "Tidak dikongsi"], ["On the map", "在地图上", "Di peta"],
  ["Finding…", "定位中……", "Mencari…"], ["Set status", "设置状态", "Tetapkan status"], ["Clear status", "清除状态", "Kosongkan status"],
  ["What are you up to?", "你在做什么？", "Anda sedang buat apa?"], ["See all", "查看全部", "Lihat semua"], ["Nothing planned", "暂无计划", "Tiada rancangan"],
  ["Today", "今天", "Hari ini"], ["This week", "本周", "Minggu ini"], ["You", "你", "Anda"], ["Your partner", "你的另一半", "Pasangan anda"],
  // common actions
  ["Save", "保存", "Simpan"], ["💾 Save", "💾 保存", "💾 Simpan"], ["Cancel", "取消", "Batal"], ["Delete", "删除", "Padam"], ["Add", "添加", "Tambah"],
  ["Edit", "编辑", "Sunting"], ["Remove", "移除", "Buang"], ["Change", "更改", "Tukar"], ["Yes", "是", "Ya"], ["Continue", "继续", "Teruskan"],
  ["Try again", "重试", "Cuba lagi"], ["Not now", "以后再说", "Bukan sekarang"], ["Show", "显示", "Tunjuk"], ["Join", "加入", "Sertai"],
  ["Loading…", "加载中……", "Memuatkan…"], ["Saved", "已保存", "Disimpan"], ["Directions", "导航", "Arah"], ["↩ Undo", "↩ 撤销", "↩ Buat asal"],
  ["Turn off", "关闭", "Matikan"], ["Send something", "发点什么", "Hantar sesuatu"],
  // sign in
  ["Sign in", "登录", "Log masuk"], ["Create account", "创建账户", "Cipta akaun"], ["Username", "用户名", "Nama pengguna"],
  ["Password (8+ characters)", "密码（至少 8 位）", "Kata laluan (8+ aksara)"], ["Your name (what your partner sees)", "你的名字（对方看到的）", "Nama anda (yang pasangan lihat)"],
  ["Invite code", "邀请码", "Kod jemputan"], ["Create our space", "创建我们的空间", "Cipta ruang kita"], ["I have a code", "我有邀请码", "Saya ada kod"],
  ["Sign out", "退出登录", "Log keluar"], ["Can't reach the server.", "无法连接服务器。", "Tidak dapat menghubungi pelayan."],
  // settings
  ["Your profile", "个人资料", "Profil anda"], ["Change profile picture", "更换头像", "Tukar gambar profil"], ["Change password", "修改密码", "Tukar kata laluan"],
  ["Couple name & anniversary", "情侣名与纪念日", "Nama pasangan & ulang tahun"], ["🎨 Look and colours", "🎨 外观与颜色", "🎨 Rupa & warna"],
  ["Calm notebook", "安静笔记本", "Buku nota tenang"], ["Candy café", "糖果咖啡馆", "Kafe gula-gula"],
  ["Soft paper, quiet colours, a little smaller", "柔和纸张、安静色彩、更紧凑", "Kertas lembut, warna tenang, lebih kecil"],
  ["Glossy buttons, gingham, big and bubbly", "亮面按钮、格子布、大而可爱", "Butang berkilat, kotak-kotak, besar dan comel"],
  ["Pastel", "粉彩", "Pastel"], ["Café", "咖啡馆", "Kafe"], ["Background", "背景", "Latar belakang"], ["📓 Dot paper", "📓 点阵纸", "📓 Kertas titik"],
  ["✨ Effects", "✨ 特效", "✨ Kesan"], ["✨ Full café", "✨ 完整咖啡馆", "✨ Kafe penuh"], ["🌸 Gentle", "🌸 柔和", "🌸 Lembut"], ["🍃 Still", "🍃 静止", "🍃 Tenang"],
  ["🎵 Sound", "🎵 声音", "🎵 Bunyi"], ["Volume", "音量", "Kelantangan"], ["Camera", "摄像头", "Kamera"], ["Microphone", "麦克风", "Mikrofon"], ["Speaker", "扬声器", "Pembesar suara"],
  ["🔔 Notifications", "🔔 通知", "🔔 Pemberitahuan"], ["Turn on notifications", "开启通知", "Hidupkan pemberitahuan"], ["🔐 App lock", "🔐 应用锁", "🔐 Kunci aplikasi"],
  ["Turn on app lock", "开启应用锁", "Hidupkan kunci aplikasi"], ["📱 Signed-in devices", "📱 已登录设备", "📱 Peranti log masuk"], ["🏠 Home screen", "🏠 首页布局", "🏠 Skrin utama"],
  ["Choose what shows on Home.", "选择首页显示的内容。", "Pilih apa yang dipaparkan di Utama."], ["Your cat 🐾", "你的猫 🐾", "Kucing anda 🐾"], ["Cat's name", "猫的名字", "Nama kucing"],
  ["Unpair", "解除配对", "Nyahpasang"], ["Language", "语言", "Bahasa"],
  // map
  ["Open the map", "打开地图", "Buka peta"], ["Save a place", "保存地点", "Simpan tempat"], ["➕ Save place", "➕ 保存地点", "➕ Simpan tempat"],
  ["🙋 Me", "🙋 我", "🙋 Saya"], ["💞 Both", "💞 两人", "💞 Berdua"], ["〰️ Their day", "〰️ 对方的轨迹", "〰️ Hari mereka"], ["🗺️ Map style", "🗺️ 地图样式", "🗺️ Gaya peta"],
  ["No location yet", "暂无位置", "Belum ada lokasi"], ["Couldn't get your location", "无法获取你的位置", "Tidak dapat dapatkan lokasi anda"],
  // calendar
  ["Everyone", "所有人", "Semua"], ["Mine", "我的", "Saya"], ["Theirs", "对方的", "Mereka"], ["New plan", "新计划", "Rancangan baru"], ["Search plans", "搜索计划", "Cari rancangan"],
  ["Holidays on the calendar", "日历上的节假日", "Cuti dalam kalendar"], ["Country", "国家", "Negara"], ["Show on calendar", "显示在日历上", "Papar dalam kalendar"],
  ["National public holidays", "全国公共假日", "Cuti umum kebangsaan"], ["Public + state/regional holidays", "公共假日 + 州/地区假日", "Cuti umum + cuti negeri"],
  ["💰 Paydays & bills", "💰 发薪日与账单", "💰 Hari gaji & bil"], ["Our anniversary", "我们的纪念日", "Ulang tahun kita"],
  // water & food
  ["Daily water goal", "每日饮水目标", "Sasaran air harian"], ["Goals per drink", "各饮品目标", "Sasaran setiap minuman"], ["🎯 Goals per drink", "🎯 各饮品目标", "🎯 Sasaran setiap minuman"],
  ["Set goals", "设置目标", "Tetapkan sasaran"], ["Save goals", "保存目标", "Simpan sasaran"], ["Streak", "连续天数", "Rekod berturut"], ["Goal", "目标", "Sasaran"],
  ["Last 14 days", "最近 14 天", "14 hari lepas"], ["Work it out from my weight", "根据体重计算", "Kira daripada berat saya"],
  ["Breakfast", "早餐", "Sarapan"], ["Lunch", "午餐", "Makan tengah hari"], ["Dinner", "晚餐", "Makan malam"], ["Snack", "零食", "Snek"],
  ["+ Add food", "+ 添加食物", "+ Tambah makanan"], ["✏️ Custom food", "✏️ 自定义食物", "✏️ Makanan sendiri"], ["Your usual", "你常吃的", "Kebiasaan anda"],
  ["Protein", "蛋白质", "Protein"], ["Carbs", "碳水", "Karbohidrat"], ["Fat", "脂肪", "Lemak"], ["Calories (kcal)", "卡路里（千卡）", "Kalori (kcal)"],
  // on your own / linking
  ["Start on my own", "先自己使用", "Mula sendiri"], ["Link with my partner", "与另一半连接", "Hubungkan dengan pasangan"], ["Link a partner", "连接另一半", "Hubungkan pasangan"],
  ["Just you, for now", "目前只有你", "Hanya anda, buat masa ini"], ["Share my code", "分享我的代码", "Kongsi kod saya"], ["Their 6-letter code", "对方的 6 位代码", "Kod 6 huruf mereka"],
  ["Uncouple", "解除连接", "Putuskan pasangan"], ["Chat and calls need a partner", "聊天和通话需要连接另一半", "Sembang dan panggilan perlukan pasangan"],
  ["The live map need a partner", "实时地图需要连接另一半", "Peta langsung perlukan pasangan"], ["Live games need a partner", "实时游戏需要连接另一半", "Permainan langsung perlukan pasangan"],
  ["What are you up to?", "你在做什么？", "Apa yang anda buat?"],
  // sign in (new)
  ["Email, phone or username", "邮箱、手机号或用户名", "E-mel, telefon atau nama pengguna"], ["Password", "密码", "Kata laluan"], ["Your name", "你的名字", "Nama anda"],
  ["✉️ Email", "✉️ 邮箱", "✉️ E-mel"], ["📱 Phone", "📱 手机", "📱 Telefon"], ["👤 Username", "👤 用户名", "👤 Nama pengguna"], ["Welcome back.", "欢迎回来。", "Selamat kembali."],
  ["Continue with Google", "使用 Google 继续", "Teruskan dengan Google"], ["Continue with Microsoft", "使用 Microsoft 继续", "Teruskan dengan Microsoft"], ["or", "或", "atau"],
  // settings (new)
  ["Account", "账户", "Akaun"], ["Personal info", "个人信息", "Maklumat peribadi"], ["Sign-in & security", "登录与安全", "Log masuk & keselamatan"],
  ["You & your partner", "你和另一半", "Anda & pasangan"], ["Preferences", "偏好设置", "Keutamaan"], ["Appearance", "外观", "Paparan"],
  ["Sound & notifications", "声音与通知", "Bunyi & pemberitahuan"], ["Privacy", "隐私", "Privasi"], ["Privacy & data", "隐私与数据", "Privasi & data"],
  ["Finish your profile", "完善个人资料", "Lengkapkan profil anda"], ["Basics", "基本信息", "Asas"], ["Gender", "性别", "Jantina"], ["Male", "男", "Lelaki"], ["Female", "女", "Perempuan"],
  ["Other", "其他", "Lain-lain"], ["Prefer not to say", "不愿透露", "Tidak mahu nyatakan"], ["Pronouns", "代称", "Kata ganti diri"], ["Birthday", "生日", "Hari jadi"],
  ["Where you're from", "来自哪里", "Asal anda"], ["Nationality", "国籍", "Kewarganegaraan"], ["Languages", "语言", "Bahasa"], ["Address", "地址", "Alamat"],
  ["Body & goals", "身体与目标", "Badan & matlamat"], ["Health basics", "健康基本信息", "Asas kesihatan"], ["Blood type", "血型", "Jenis darah"], ["Allergies", "过敏", "Alahan"],
  ["Emergency contact", "紧急联系人", "Hubungan kecemasan"], ["Not set", "未设置", "Belum ditetapkan"], ["Ways to sign in", "登录方式", "Cara log masuk"],
  ["Email", "邮箱", "E-mel"], ["Phone", "手机", "Telefon"], ["Linked accounts", "已关联账户", "Akaun dipautkan"], ["Not added", "未添加", "Belum ditambah"],
  ["Set a password", "设置密码", "Tetapkan kata laluan"], ["Your data", "你的数据", "Data anda"], ["Download my data", "下载我的数据", "Muat turun data saya"], ["Delete account", "删除账户", "Padam akaun"],
  // health
  ["Health", "健康", "Kesihatan"], ["Medicine reminders, fever & symptoms, self-care guide", "用药提醒、发烧与症状、自我护理指南", "Peringatan ubat, demam & simptom, panduan penjagaan diri"],
  ["Medicines", "药物", "Ubat-ubatan"], ["Fever", "发烧", "Demam"], ["Guide", "指南", "Panduan"], ["Today's medicines", "今天的药", "Ubat hari ini"],
  ["Taken", "已服用", "Sudah makan"], ["Skip", "跳过", "Langkau"], ["Take now", "现在服用", "Makan sekarang"], ["When needed", "需要时", "Bila perlu"],
  ["Add a medicine", "添加药物", "Tambah ubat"], ["Medicine", "药物", "Ubat"], ["What it's for", "用途", "Untuk apa"], ["Dose", "剂量", "Dos"],
  ["How often", "频率", "Berapa kerap"], ["Once a day", "每天一次", "Sekali sehari"], ["Twice", "两次", "Dua kali"], ["3 times", "三次", "3 kali"], ["4 times", "四次", "4 kali"],
  ["At night", "晚上", "Waktu malam"], ["My times", "自定时间", "Masa saya"], ["Before food", "饭前", "Sebelum makan"], ["With food", "随餐", "Semasa makan"], ["After food", "饭后", "Selepas makan"],
  ["Any time", "任何时间", "Bila-bila masa"], ["Common medicines", "常用药物", "Ubat biasa"], ["What may help", "可能有帮助", "Apa yang mungkin membantu"], ["Log", "记录", "Log"],
  ["How are you feeling?", "你感觉怎么样？", "Bagaimana perasaan anda?"], ["Temperature (°C)", "体温（°C）", "Suhu (°C)"], ["Symptoms", "症状", "Simptom"], ["How unwell", "不适程度", "Tahap tidak sihat"],
  ["Common illnesses", "常见疾病", "Penyakit biasa"], ["Staying well", "保持健康", "Kekal sihat"], ["Nothing scheduled today.", "今天没有安排。", "Tiada jadual hari ini."],
  ["Usually helps", "通常有帮助", "Biasanya membantu"], ["See a doctor if", "如出现以下情况请看医生", "Jumpa doktor jika"], ["Time to refill", "该补药了", "Masa untuk tambah stok"],
  ["Normal", "正常", "Normal"], ["High fever", "高烧", "Demam tinggi"], ["Very high fever", "超高烧", "Demam sangat tinggi"],
  // map & music
  ["🗺️ Map style", "🗺️ 地图样式", "🗺️ Gaya peta"], ["Map style", "地图样式", "Gaya peta"], ["✨ Auto", "✨ 自动", "✨ Auto"], ["🗺️ Streets", "🗺️ 街道", "🗺️ Jalan"],
  ["🤍 Soft", "🤍 柔和", "🤍 Lembut"], ["🌙 Dark", "🌙 深色", "🌙 Gelap"], ["🛰️ Satellite", "🛰️ 卫星", "🛰️ Satelit"], ["🧭 Humanitarian", "🧭 人道主义", "🧭 Kemanusiaan"],
  ["Music", "音乐", "Muzik"], ["Music style", "音乐风格", "Gaya muzik"], ["Background music while Meowfee is open: pick a style below", "打开 Meowfee 时的背景音乐：在下方选择风格", "Muzik latar semasa Meowfee dibuka: pilih gaya di bawah"],
  ["Status", "状态", "Status"], ["Battery", "电量", "Bateri"], ["Place", "地点", "Tempat"], ["Speed", "速度", "Kelajuan"], ["Location", "位置", "Lokasi"], ["Doing", "正在做", "Sedang buat"],
  ["Every screen, menu and button. Things people write (messages, notes, names) stay as written.", "所有页面、菜单和按钮。大家写的内容（消息、笔记、名字）保持原样。", "Semua skrin, menu dan butang. Apa yang orang tulis (mesej, nota, nama) kekal seperti asal."],
  ["Good", "好", "Baik"], ["Miss", "想念", "Rindu"], ["Love", "爱", "Sayang"], ["Light", "浅色", "Cerah"], ["Never", "从不", "Tidak pernah"],
  ["Get my code", "获取我的代码", "Dapatkan kod saya"], ["Terms", "条款", "Terma"], ["Privacy policy", "隐私政策", "Dasar privasi"], ["Terms of use", "使用条款", "Terma penggunaan"],
  ["By creating an account you agree to the ", "创建账户即表示你同意", "Dengan mencipta akaun, anda bersetuju dengan "], ["Run this Meowfee", "管理此 Meowfee", "Urus Meowfee ini"], ["Admin", "管理员", "Pentadbir"], ["Accounts", "账户", "Akaun"], ["Suspend", "停用", "Gantung"], ["Restore", "恢复", "Pulihkan"],
  // menu & life groups (clearer names)
  ["Our life together", "我们的生活", "Hidup kita bersama"], ["Shared plans & money", "共同计划与理财", "Rancangan & wang bersama"],
  ["Health & body", "健康与身体", "Kesihatan & badan"], ["Journal & mood", "日记与心情", "Jurnal & mood"], ["Daily helpers", "日常助手", "Pembantu harian"],
  ["Learn & enjoy", "学习与娱乐", "Belajar & hiburan"], ["Clock & alarms", "时钟与闹钟", "Jam & penggera"], ["Learn", "学习", "Belajar"],
  ["Books, music & films", "书籍、音乐与电影", "Buku, muzik & filem"], ["Media converter", "媒体转换", "Penukar media"],
  ["Fun facts", "趣味知识", "Fakta menarik"], ["Family tree", "家谱", "Salasilah keluarga"], ["Voice memos", "语音备忘", "Memo suara"],
  ["Help & FAQ", "帮助与常见问题", "Bantuan & Soalan Lazim"], ["Updates", "更新", "Kemas kini"], ["Feedback", "反馈", "Maklum balas"],
  // help & faq
  ["Getting started", "入门", "Bermula"], ["Menu & finding things", "菜单与查找", "Menu & mencari"], ["Chat, friends & calls", "聊天、好友与通话", "Sembang, rakan & panggilan"],
  ["Map & sharing", "地图与共享", "Peta & perkongsian"], ["Pet & games", "宠物与游戏", "Haiwan & permainan"], ["Look & feel", "外观", "Rupa & gaya"],
  ["Privacy & account", "隐私与账户", "Privasi & akaun"], ["Help & feedback", "帮助与反馈", "Bantuan & maklum balas"],
  ["Search the help…", "搜索帮助…", "Cari bantuan…"], ["Search the help", "搜索帮助", "Cari bantuan"], ["Open it", "打开", "Buka"],
  ["Can't find your answer?", "找不到答案？", "Tidak jumpa jawapan?"], ["Ask in Feedback", "在反馈中提问", "Tanya dalam Maklum balas"],
  ["Nothing matches. Try other words, or ask us in Feedback.", "没有匹配的结果。换个说法试试，或在反馈中问我们。", "Tiada padanan. Cuba perkataan lain, atau tanya kami dalam Maklum balas."],
  ["Everything Meowfee can do, in plain words.", "用简单的话介绍 Meowfee 的所有功能。", "Semua yang Meowfee boleh buat, dalam kata-kata mudah."],
  ["Everything Meowfee can do, in plain words. Works the same on your own.", "用简单的话介绍 Meowfee 的所有功能。一个人用也一样。", "Semua yang Meowfee boleh buat, dalam kata-kata mudah. Sama sahaja jika seorang diri."],
  ["What is Meowfee?", "Meowfee 是什么？", "Apakah Meowfee?"], ["How do I use it on my own?", "一个人怎么用？", "Bagaimana guna seorang diri?"],
  ["How do I link with my partner?", "如何与另一半连接？", "Bagaimana pautkan dengan pasangan saya?"],
  ["How do I install it like a normal app?", "如何像普通应用一样安装？", "Bagaimana pasang seperti aplikasi biasa?"], ["Where is everything?", "所有功能在哪里？", "Di mana semuanya?"],
  ["How does the menu work?", "菜单怎么用？", "Bagaimana menu berfungsi?"], ["What are the bottom tabs?", "底部标签是什么？", "Apakah tab di bawah?"],
  ["How do I search?", "如何搜索？", "Bagaimana mencari?"], ["Where did the tools go?", "工具去哪儿了？", "Ke mana perginya alat-alat?"],
  ["What's the difference between Chat, Friends and Community?", "聊天、好友和社区有什么区别？", "Apa beza Sembang, Rakan dan Komuniti?"],
  ["Can I send photos, voice notes and stickers?", "可以发送照片、语音和贴纸吗？", "Bolehkah saya hantar foto, nota suara dan pelekat?"],
  ["How do calls work?", "通话如何进行？", "Bagaimana panggilan berfungsi?"], ["What is Rooms?", "Rooms 是什么？", "Apakah Rooms?"],
  ["What exactly do I share?", "我到底共享了什么？", "Apa sebenarnya yang saya kongsi?"], ["What is the Map for?", "地图有什么用？", "Peta untuk apa?"],
  ["Calendar vs Countdowns vs Reminders?", "日历、倒数日和提醒有什么不同？", "Kalendar, Kira detik atau Peringatan?"],
  ["Where do I track money?", "在哪里记录理财？", "Di mana menjejak wang?"], ["Where do I track my health?", "在哪里记录健康？", "Di mana menjejak kesihatan saya?"],
  ["Diary, Memos, Letters: which one?", "日记、便签、情书：用哪个？", "Diari, Memo, Surat: yang mana?"],
  ["What are Lists and the Wishlist for?", "清单和心愿单有什么用？", "Senarai dan Senarai hajat untuk apa?"],
  ["Photos, Story and Family tree?", "相册、故事和家谱？", "Foto, Kisah dan Salasilah keluarga?"],
  ["What are Moods and Voice memos?", "心情和语音备忘是什么？", "Apakah Mood dan Memo suara?"], ["What is Fun facts?", "趣味知识是什么？", "Apakah Fakta menarik?"],
  ["What are Habits and Insights?", "习惯和数据洞察是什么？", "Apakah Tabiat dan Wawasan?"], ["How do I pin tools?", "如何置顶工具？", "Bagaimana menyemat alat?"],
  ["What do the daily helpers do?", "日常助手能做什么？", "Apa yang pembantu harian buat?"],
  ["Where are books, music and courses?", "书籍、音乐和课程在哪里？", "Di mana buku, muzik dan kursus?"],
  ["What is the pet?", "宠物是什么？", "Apakah haiwan anda?"], ["What games are there?", "有哪些游戏？", "Ada permainan apa?"],
  ["Which games need two people?", "哪些游戏需要两个人？", "Permainan mana perlukan dua orang?"],
  ["How do I change the look?", "如何更改外观？", "Bagaimana menukar rupa?"], ["Can I use another language?", "可以用其他语言吗？", "Bolehkah saya guna bahasa lain?"],
  ["What are the holiday themes?", "节日主题是什么？", "Apakah tema perayaan?"], ["Who can see my data?", "谁能看到我的数据？", "Siapa boleh lihat data saya?"],
  ["How do I lock the app?", "如何锁定应用？", "Bagaimana mengunci aplikasi?"], ["I forgot my password.", "我忘记密码了。", "Saya terlupa kata laluan."],
  ["How do I report a problem or suggest something?", "如何报告问题或提出建议？", "Bagaimana melaporkan masalah atau memberi cadangan?"],
  ["Where can I see what's new?", "在哪里查看新内容？", "Di mana boleh lihat yang terkini?"],
];
let DICT = new Map(), GEN = [];
function build() {
  DICT = new Map(Object.entries(TEXT).map(([en, [zh, ms]]) => [en, { zh, ms }]));
  for (const [en, zh, ms] of T) DICT.set(en, { zh, ms });   // the hand-written table wins
  GEN = Object.entries(GEN_PATTERNS)
    .sort((a, b) => b[0].replace(/\{\d+\}/g, "").length - a[0].replace(/\{\d+\}/g, "").length)
    .map(([en, [zh, ms]]) => {
      const order = [...en.matchAll(/\{(\d+)\}/g)].map((m) => m[1]);
      const re = new RegExp("^" + en.split(/\{\d+\}/).map(esc).join("(.+?)") + "$", "s");
      return [re, order, { zh, ms }];
    });
  CACHE.clear();
}
// a few patterns with numbers in them
const PATTERNS = [
  [/^In (\d+) days$/, { zh: "$1 天后", ms: "Dalam $1 hari" }], [/^Tomorrow$/, { zh: "明天", ms: "Esok" }],
  [/^(\d+) min$/, { zh: "$1 分钟", ms: "$1 min" }], [/^updated (.+)$/, { zh: "更新于 $1", ms: "dikemas kini $1" }],
];
const SKIP = "input, textarea, select option, script, style, code, pre, [contenteditable], .msg, .no-i18n, .cat, .memo, .letter, .note-body, .diary-body";

// Generated patterns: "{1} is feeling {2}" → /^(.+?) is feeling (.+?)$/, longest (most specific) first.
const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function fill(tpl, order, m) { return tpl.replace(/\{(\d+)\}/g, (_, n) => { const i = order.indexOf(n); return i >= 0 ? (tr(m[i + 1], LANG_NOW) || m[i + 1]) : ""; }); }
let LANG_NOW = "en";
// Results are cached: the same strings come back all the time (clock ticks, live
// updates, re-renders), and each miss would test hundreds of patterns.
const CACHE = new Map();
function tr(s, l) {
  const t = s.trim();
  if (!t || !/\p{L}/u.test(t)) return null;   // numbers, symbols, emoji: nothing to translate
  const key = l + "\u0000" + t;
  if (CACHE.has(key)) { const v = CACHE.get(key); return v == null ? null : s.replace(t, v); }
  const v = trCore(t, l);
  if (CACHE.size > 20000) CACHE.clear();
  CACHE.set(key, v == null ? null : v);
  return v == null ? null : s.replace(t, v);
}
function trCore(s, l) {
  const t = s;
  const hit = DICT.get(t)?.[l];
  if (hit) return s.replace(t, hit);
  // "🤩 Amazing", "• Walking:", "(Optional)": look past emoji, bullets and punctuation
  const m = t.match(/^([^\p{L}]*?)(\p{L}[\s\S]*?\p{L}|\p{L})([^\p{L}]*)$/u);
  if (m && (m[1] || m[3])) { const core = DICT.get(m[2])?.[l]; if (core) return s.replace(t, m[1] + core + m[3]); }
  for (const [re, out] of PATTERNS) if (re.test(t)) return s.replace(t, t.replace(re, out[l]));
  for (const [re, order, out] of GEN) { const m = t.match(re); if (m) { LANG_NOW = l; return s.replace(t, fill(out[l], order, m)); } }
  // "Walking · 30 min · today": each part on its own
  if (/ · | — |: /.test(t)) {
    const parts = t.split(/( · | — |: )/);
    let changed = false;
    const out = parts.map((x, i) => { if (i % 2) return x; const v = tr(x, l); if (v != null) { changed = true; return v; } return x; });
    if (changed) return s.replace(t, out.join(""));
  }
  return null;
}
function translate(root, l) {
  if (root.nodeType === 3) { if (!root.parentElement?.closest(SKIP)) { const v = tr(root.nodeValue, l); if (v) root.nodeValue = v; } return; }
  if (root.nodeType !== 1 || root.closest?.(SKIP)) return;
  for (const a of ["placeholder", "title", "aria-label"]) for (const el of [root, ...root.querySelectorAll(`[${a}]`)]) {
    const v = el.getAttribute?.(a); if (v && !el.closest(SKIP)) { const x = tr(v, l); if (x) el.setAttribute(a, x); }
  }
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    if (n.parentElement?.closest(SKIP)) continue;
    const v = tr(n.nodeValue, l); if (v) n.nodeValue = v;
  }
}

let observer = null;
// Dates and times written with the browser's default locale follow Meowfee's language instead.
const LOCALE = { zh: "zh-CN", ms: "ms-MY" };
let datesPatched = false;
function patchDates(l) {
  if (datesPatched || !LOCALE[l]) return;
  datesPatched = true;
  const loc = LOCALE[l];
  const use = (x) => (x == null || (Array.isArray(x) && !x.length) ? loc : x);
  for (const [proto, names] of [[Date.prototype, ["toLocaleDateString", "toLocaleTimeString", "toLocaleString"]], [Number.prototype, ["toLocaleString"]]]) {
    for (const n of names) { const orig = proto[n]; proto[n] = function (locales, opts) { return orig.call(this, use(locales), opts); }; }
  }
  const DTF = Intl.DateTimeFormat;
  Intl.DateTimeFormat = function (locales, opts) { return new DTF(use(locales), opts); };
  Intl.DateTimeFormat.prototype = DTF.prototype; Intl.DateTimeFormat.supportedLocalesOf = DTF.supportedLocalesOf;
}
export function startI18n() {
  const l = lang();
  patchDates(l);
  document.documentElement.lang = l === "zh" ? "zh-Hans" : l;
  observer?.disconnect(); observer = null;
  if (l === "en") return;
  i18nReady.then(() => watch(l));
}
function watch(l) {
  observer?.disconnect();
  translate(document.body, l);
  let queued = new Set(), raf = 0;
  observer = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === "characterData") queued.add(m.target);
      else for (const n of m.addedNodes) queued.add(n);
    }
    if (!raf) raf = requestAnimationFrame(() => {
      raf = 0; const batch = queued; queued = new Set();
      observer.disconnect();                       // don't react to our own changes
      for (const n of batch) if (n.isConnected) translate(n, l);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}
export async function setLang(l) {
  try { localStorage.setItem(KEY, l); } catch {}
  // Save it to your account first, or the reload would bring the old language back.
  try { await Promise.race([flushPrefs(), new Promise((r) => setTimeout(r, 4000))]); } catch {}
  try { sessionStorage.setItem("meowfee.langReload", l); } catch {}
  location.reload();   // simplest way to bring every screen back in the new language
}
