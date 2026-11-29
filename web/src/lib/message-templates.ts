import { selectFromTable, insertIntoTable, updateTable } from "./admin-db-proxy";

// Variable placeholder definitions
export const VARIABLE_PLACEHOLDERS = {
  user_name: "予約者名",
  line_display_name: "LINE表示名",
  reservation_date: "予約日（月日）",
  reservation_date_md: "予約日（月日）",
  reservation_time: "予約時間",
  treatment_name: "商品",
  treatment_quantity: "数量",
  treatment_price: "価格",
  cancel_url: "キャンセルURL",
  change_url: "変更URL",
} as const;

export type VariableName = keyof typeof VARIABLE_PLACEHOLDERS;

// LINE Emoji definitions
// 使用可能: productId 5ac1bfd5040ab15980c9b435 のみ、emojiId 001〜190
export const LINE_EMOJI_PRODUCT_ID = "5ac1bfd5040ab15980c9b435";
export const LINE_EMOJI_ID_MIN = 1;
export const LINE_EMOJI_ID_MAX = 190;

export type LineEmoji = {
  productId: string;
  emojiId: string;
  displayName: string;
  emoji: string; // Actual emoji character for preview
};

// 001-029 の表示名・プレビュー用Unicode絵文字（既知のもの）
const LINE_EMOJI_KNOWN: Record<string, { displayName: string; emoji: string }> = {
  "001": { displayName: "smile", emoji: "😊" },
  "002": { displayName: "love", emoji: "❤️" },
  "003": { displayName: "wow", emoji: "😮" },
  "004": { displayName: "sad", emoji: "😢" },
  "005": { displayName: "angry", emoji: "😠" },
  "006": { displayName: "cool", emoji: "😎" },
  "007": { displayName: "happy", emoji: "😄" },
  "008": { displayName: "excited", emoji: "🤩" },
  "009": { displayName: "thank you", emoji: "🙏" },
  "010": { displayName: "clap", emoji: "👏" },
  "011": { displayName: "thumbs up", emoji: "👍" },
  "012": { displayName: "thumbs down", emoji: "👎" },
  "013": { displayName: "ok hand", emoji: "👌" },
  "014": { displayName: "wave", emoji: "👋" },
  "015": { displayName: "point right", emoji: "👉" },
  "016": { displayName: "point left", emoji: "👈" },
  "017": { displayName: "point up", emoji: "👆" },
  "018": { displayName: "point down", emoji: "👇" },
  "019": { displayName: "fire", emoji: "🔥" },
  "020": { displayName: "star", emoji: "⭐" },
  "021": { displayName: "sparkles", emoji: "✨" },
  "022": { displayName: "check mark", emoji: "✅" },
  "023": { displayName: "cross mark", emoji: "❌" },
  "024": { displayName: "question mark", emoji: "❓" },
  "025": { displayName: "exclamation mark", emoji: "❗" },
  "026": { displayName: "calendar", emoji: "📅" },
  "027": { displayName: "clock", emoji: "🕐" },
  "028": { displayName: "money", emoji: "💰" },
  "029": { displayName: "gift", emoji: "🎁" },
};

export const LINE_EMOJIS: LineEmoji[] = Array.from(
  { length: LINE_EMOJI_ID_MAX - LINE_EMOJI_ID_MIN + 1 },
  (_, i) => {
    const emojiId = String(i + LINE_EMOJI_ID_MIN).padStart(3, "0");
    const known = LINE_EMOJI_KNOWN[emojiId];
    return {
      productId: LINE_EMOJI_PRODUCT_ID,
      emojiId,
      displayName: known?.displayName ?? emojiId,
      emoji: known?.emoji ?? "😀",
    };
  }
);

// Unicode絵文字のカテゴリ別定義（検索クエリ用）
export type UnicodeEmojiCategory = {
  name: string;
  emojis: Array<{ emoji: string; name: string }>;
};

export const UNICODE_EMOJI_CATEGORIES: UnicodeEmojiCategory[] = [
  {
    name: "顔・感情",
    emojis: [
      { emoji: "😊", name: "smile" },
      { emoji: "😄", name: "grinning" },
      { emoji: "😃", name: "grinning with big eyes" },
      { emoji: "😁", name: "beaming" },
      { emoji: "😆", name: "squinting" },
      { emoji: "😅", name: "sweat smile" },
      { emoji: "🤣", name: "rolling on floor" },
      { emoji: "😂", name: "tears of joy" },
      { emoji: "🙂", name: "slightly smiling" },
      { emoji: "🙃", name: "upside down" },
      { emoji: "😉", name: "winking" },
      { emoji: "😌", name: "relieved" },
      { emoji: "😍", name: "heart eyes" },
      { emoji: "🥰", name: "smiling with hearts" },
      { emoji: "😘", name: "kissing" },
      { emoji: "😗", name: "kissing face" },
      { emoji: "😙", name: "kissing with smiling eyes" },
      { emoji: "😚", name: "kissing with closed eyes" },
      { emoji: "😋", name: "savoring food" },
      { emoji: "😛", name: "tongue out" },
      { emoji: "😝", name: "squinting tongue" },
      { emoji: "😜", name: "winking tongue" },
      { emoji: "🤪", name: "zany" },
      { emoji: "🤨", name: "raised eyebrow" },
      { emoji: "🧐", name: "monocle" },
      { emoji: "🤓", name: "nerd" },
      { emoji: "😎", name: "cool" },
      { emoji: "🤩", name: "star struck" },
      { emoji: "🥳", name: "partying" },
      { emoji: "😏", name: "smirking" },
      { emoji: "😒", name: "unamused" },
      { emoji: "😞", name: "disappointed" },
      { emoji: "😔", name: "pensive" },
      { emoji: "😟", name: "worried" },
      { emoji: "😕", name: "slightly frowning" },
      { emoji: "🙁", name: "frowning" },
      { emoji: "☹️", name: "frowning face" },
      { emoji: "😣", name: "persevering" },
      { emoji: "😖", name: "confounded" },
      { emoji: "😫", name: "tired" },
      { emoji: "😩", name: "weary" },
      { emoji: "🥺", name: "pleading" },
      { emoji: "😢", name: "crying" },
      { emoji: "😭", name: "loudly crying" },
      { emoji: "😤", name: "triumph" },
      { emoji: "😠", name: "angry" },
      { emoji: "😡", name: "pouting" },
      { emoji: "🤬", name: "cursing" },
      { emoji: "🤯", name: "exploding head" },
      { emoji: "😳", name: "flushed" },
      { emoji: "🥵", name: "hot" },
      { emoji: "🥶", name: "cold" },
      { emoji: "😱", name: "screaming" },
      { emoji: "😨", name: "fearful" },
      { emoji: "😰", name: "anxious" },
      { emoji: "😥", name: "sad but relieved" },
      { emoji: "😓", name: "downcast" },
    ],
  },
  {
    name: "ジェスチャー",
    emojis: [
      { emoji: "👋", name: "wave" },
      { emoji: "🤚", name: "raised back of hand" },
      { emoji: "🖐", name: "hand with fingers splayed" },
      { emoji: "✋", name: "raised hand" },
      { emoji: "🖖", name: "vulcan salute" },
      { emoji: "👌", name: "ok hand" },
      { emoji: "🤏", name: "pinching hand" },
      { emoji: "✌️", name: "victory hand" },
      { emoji: "🤞", name: "crossed fingers" },
      { emoji: "🤟", name: "love you gesture" },
      { emoji: "🤘", name: "sign of the horns" },
      { emoji: "🤙", name: "call me hand" },
      { emoji: "👈", name: "point left" },
      { emoji: "👉", name: "point right" },
      { emoji: "👆", name: "point up" },
      { emoji: "🖕", name: "middle finger" },
      { emoji: "👇", name: "point down" },
      { emoji: "☝️", name: "index pointing up" },
      { emoji: "👍", name: "thumbs up" },
      { emoji: "👎", name: "thumbs down" },
      { emoji: "✊", name: "raised fist" },
      { emoji: "👊", name: "oncoming fist" },
      { emoji: "🤛", name: "left facing fist" },
      { emoji: "🤜", name: "right facing fist" },
      { emoji: "👏", name: "clapping" },
      { emoji: "🙌", name: "raising hands" },
      { emoji: "👐", name: "open hands" },
      { emoji: "🤲", name: "palms up together" },
      { emoji: "🤝", name: "handshake" },
      { emoji: "🙏", name: "folded hands" },
    ],
  },
  {
    name: "記号・マーク",
    emojis: [
      { emoji: "✅", name: "check mark" },
      { emoji: "❌", name: "cross mark" },
      { emoji: "❓", name: "question mark" },
      { emoji: "❗", name: "exclamation mark" },
      { emoji: "❕", name: "white exclamation mark" },
      { emoji: "❔", name: "white question mark" },
      { emoji: "💯", name: "hundred" },
      { emoji: "🔴", name: "red circle" },
      { emoji: "🟠", name: "orange circle" },
      { emoji: "🟡", name: "yellow circle" },
      { emoji: "🟢", name: "green circle" },
      { emoji: "🔵", name: "blue circle" },
      { emoji: "🟣", name: "purple circle" },
      { emoji: "⚫", name: "black circle" },
      { emoji: "⚪", name: "white circle" },
      { emoji: "🟤", name: "brown circle" },
      { emoji: "🔶", name: "large orange diamond" },
      { emoji: "🔷", name: "large blue diamond" },
      { emoji: "🔸", name: "small orange diamond" },
      { emoji: "🔹", name: "small blue diamond" },
      { emoji: "🔺", name: "red triangle up" },
      { emoji: "🔻", name: "red triangle down" },
      { emoji: "💠", name: "diamond with dot" },
      { emoji: "🔘", name: "radio button" },
      { emoji: "🔳", name: "white square button" },
      { emoji: "🔲", name: "black square button" },
    ],
  },
  {
    name: "よく使われる",
    emojis: [
      { emoji: "⭐", name: "star" },
      { emoji: "🌟", name: "glowing star" },
      { emoji: "✨", name: "sparkles" },
      { emoji: "💫", name: "dizzy" },
      { emoji: "💥", name: "collision" },
      { emoji: "💢", name: "anger symbol" },
      { emoji: "💤", name: "zzz" },
      { emoji: "💨", name: "dashing away" },
      { emoji: "🔥", name: "fire" },
      { emoji: "💧", name: "droplet" },
      { emoji: "💦", name: "sweat droplets" },
      { emoji: "☀️", name: "sun" },
      { emoji: "🌙", name: "crescent moon" },
      { emoji: "🌈", name: "rainbow" },
      { emoji: "☁️", name: "cloud" },
      { emoji: "⛄", name: "snowman" },
      { emoji: "⚡", name: "lightning" },
      { emoji: "☔", name: "umbrella with rain" },
      { emoji: "☂️", name: "umbrella" },
      { emoji: "🌊", name: "water wave" },
      { emoji: "🎄", name: "christmas tree" },
      { emoji: "🎅", name: "santa claus" },
      { emoji: "🎁", name: "gift" },
      { emoji: "🎀", name: "ribbon" },
      { emoji: "🎊", name: "confetti ball" },
      { emoji: "🎉", name: "party popper" },
      { emoji: "🎈", name: "balloon" },
      { emoji: "🎆", name: "fireworks" },
      { emoji: "🎇", name: "sparkler" },
      { emoji: "🎂", name: "birthday cake" },
      { emoji: "🍰", name: "shortcake" },
      { emoji: "🧁", name: "cupcake" },
      { emoji: "🍪", name: "cookie" },
      { emoji: "🍫", name: "chocolate bar" },
      { emoji: "🍬", name: "candy" },
      { emoji: "🍭", name: "lollipop" },
      { emoji: "🍮", name: "custard" },
      { emoji: "🍯", name: "honey pot" },
      { emoji: "🍼", name: "baby bottle" },
      { emoji: "☕", name: "hot beverage" },
      { emoji: "🍵", name: "teacup" },
      { emoji: "🍶", name: "sake" },
      { emoji: "🍾", name: "champagne" },
      { emoji: "🍷", name: "wine glass" },
      { emoji: "🍸", name: "cocktail glass" },
      { emoji: "🍹", name: "tropical drink" },
      { emoji: "🍺", name: "beer mug" },
      { emoji: "🍻", name: "clinking beer mugs" },
      { emoji: "🥂", name: "clinking glasses" },
      { emoji: "🥃", name: "tumbler glass" },
      { emoji: "🥤", name: "cup with straw" },
      { emoji: "🧃", name: "beverage box" },
      { emoji: "🧉", name: "mate" },
      { emoji: "🧊", name: "ice" },
      { emoji: "📅", name: "calendar" },
      { emoji: "🕐", name: "one o'clock" },
      { emoji: "🕑", name: "two o'clock" },
      { emoji: "🕒", name: "three o'clock" },
      { emoji: "🕓", name: "four o'clock" },
      { emoji: "🕔", name: "five o'clock" },
      { emoji: "🕕", name: "six o'clock" },
      { emoji: "🕖", name: "seven o'clock" },
      { emoji: "🕗", name: "eight o'clock" },
      { emoji: "🕘", name: "nine o'clock" },
      { emoji: "🕙", name: "ten o'clock" },
      { emoji: "🕚", name: "eleven o'clock" },
      { emoji: "🕛", name: "twelve o'clock" },
      { emoji: "💰", name: "money bag" },
      { emoji: "💴", name: "yen banknote" },
      { emoji: "💵", name: "dollar banknote" },
      { emoji: "💶", name: "euro banknote" },
      { emoji: "💷", name: "pound banknote" },
      { emoji: "💸", name: "money with wings" },
      { emoji: "💳", name: "credit card" },
      { emoji: "💹", name: "chart increasing" },
      // Unicode 6.0: 食べ物・飲み物
      { emoji: "🍎", name: "red apple" },
      { emoji: "🍌", name: "banana" },
      { emoji: "🍇", name: "grapes" },
      { emoji: "🍓", name: "strawberry" },
      { emoji: "🍑", name: "peach" },
      { emoji: "🍒", name: "cherries" },
      { emoji: "🍈", name: "melon" },
      { emoji: "🍉", name: "watermelon" },
      { emoji: "🍊", name: "tangerine" },
      { emoji: "🍋", name: "lemon" },
      { emoji: "🍍", name: "pineapple" },
      { emoji: "🥝", name: "kiwi fruit" },
      { emoji: "🍅", name: "tomato" },
      { emoji: "🍆", name: "eggplant" },
      { emoji: "🌽", name: "ear of corn" },
      { emoji: "🌶️", name: "hot pepper" },
      { emoji: "🌶", name: "hot pepper" },
      { emoji: "🍄", name: "mushroom" },
      { emoji: "🥜", name: "peanuts" },
      { emoji: "🌰", name: "chestnut" },
      { emoji: "🍞", name: "bread" },
      { emoji: "🥐", name: "croissant" },
      { emoji: "🥖", name: "baguette bread" },
      { emoji: "🥨", name: "pretzel" },
      { emoji: "🥯", name: "bagel" },
      { emoji: "🥞", name: "pancakes" },
      { emoji: "🧀", name: "cheese wedge" },
      { emoji: "🍖", name: "meat on bone" },
      { emoji: "🍗", name: "poultry leg" },
      { emoji: "🥩", name: "cut of meat" },
      { emoji: "🥓", name: "bacon" },
      { emoji: "🍔", name: "hamburger" },
      { emoji: "🍟", name: "french fries" },
      { emoji: "🍕", name: "pizza" },
      { emoji: "🌭", name: "hot dog" },
      { emoji: "🥪", name: "sandwich" },
      { emoji: "🌮", name: "taco" },
      { emoji: "🌯", name: "burrito" },
      { emoji: "🥙", name: "stuffed flatbread" },
      { emoji: "🥚", name: "egg" },
      { emoji: "🍳", name: "cooking" },
      { emoji: "🥘", name: "shallow pan of food" },
      { emoji: "🍲", name: "pot of food" },
      { emoji: "🥣", name: "bowl with spoon" },
      { emoji: "🥗", name: "green salad" },
      { emoji: "🍿", name: "popcorn" },
      { emoji: "🧂", name: "salt" },
      { emoji: "🥫", name: "canned food" },
      { emoji: "🍱", name: "bento box" },
      { emoji: "🍘", name: "rice cracker" },
      { emoji: "🍙", name: "rice ball" },
      { emoji: "🍚", name: "cooked rice" },
      { emoji: "🍛", name: "curry rice" },
      { emoji: "🍜", name: "steaming bowl" },
      { emoji: "🍝", name: "spaghetti" },
      { emoji: "🍠", name: "roasted sweet potato" },
      { emoji: "🍢", name: "oden" },
      { emoji: "🍣", name: "sushi" },
      { emoji: "🍤", name: "fried shrimp" },
      { emoji: "🍥", name: "fish cake with swirl" },
      { emoji: "🥮", name: "moon cake" },
      { emoji: "🍡", name: "dango" },
      { emoji: "🥟", name: "dumpling" },
      { emoji: "🥠", name: "fortune cookie" },
      { emoji: "🥡", name: "takeout box" },
    ],
  },
  {
    name: "動物・自然",
    emojis: [
      // Unicode 6.0: 動物
      { emoji: "🐶", name: "dog face" },
      { emoji: "🐱", name: "cat face" },
      { emoji: "🐭", name: "mouse face" },
      { emoji: "🐹", name: "hamster" },
      { emoji: "🐰", name: "rabbit face" },
      { emoji: "🦊", name: "fox" },
      { emoji: "🐻", name: "bear" },
      { emoji: "🐼", name: "panda" },
      { emoji: "🐨", name: "koala" },
      { emoji: "🐯", name: "tiger face" },
      { emoji: "🦁", name: "lion" },
      { emoji: "🐮", name: "cow face" },
      { emoji: "🐷", name: "pig face" },
      { emoji: "🐽", name: "pig nose" },
      { emoji: "🐸", name: "frog" },
      { emoji: "🐵", name: "monkey face" },
      { emoji: "🙈", name: "see-no-evil monkey" },
      { emoji: "🙉", name: "hear-no-evil monkey" },
      { emoji: "🙊", name: "speak-no-evil monkey" },
      { emoji: "🐒", name: "monkey" },
      { emoji: "🐔", name: "chicken" },
      { emoji: "🐧", name: "penguin" },
      { emoji: "🐦", name: "bird" },
      { emoji: "🐤", name: "baby chick" },
      { emoji: "🐣", name: "hatching chick" },
      { emoji: "🐥", name: "front-facing baby chick" },
      { emoji: "🦆", name: "duck" },
      { emoji: "🦅", name: "eagle" },
      { emoji: "🦉", name: "owl" },
      { emoji: "🦇", name: "bat" },
      { emoji: "🐺", name: "wolf" },
      { emoji: "🐗", name: "boar" },
      { emoji: "🐴", name: "horse face" },
      { emoji: "🦄", name: "unicorn" },
      { emoji: "🐝", name: "honeybee" },
      { emoji: "🐛", name: "bug" },
      { emoji: "🦋", name: "butterfly" },
      { emoji: "🐌", name: "snail" },
      { emoji: "🐞", name: "lady beetle" },
      { emoji: "🐜", name: "ant" },
      { emoji: "🦟", name: "mosquito" },
      { emoji: "🦗", name: "cricket" },
      { emoji: "🕷️", name: "spider" },
      { emoji: "🦂", name: "scorpion" },
      { emoji: "🐢", name: "turtle" },
      { emoji: "🐍", name: "snake" },
      { emoji: "🐲", name: "dragon face" },
      { emoji: "🐉", name: "dragon" },
      { emoji: "🦎", name: "lizard" },
      { emoji: "🐊", name: "crocodile" },
      { emoji: "🐋", name: "whale" },
      { emoji: "🐳", name: "spouting whale" },
      { emoji: "🐟", name: "fish" },
      { emoji: "🐠", name: "tropical fish" },
      { emoji: "🐡", name: "blowfish" },
      { emoji: "🦈", name: "shark" },
      { emoji: "🐙", name: "octopus" },
      { emoji: "🐚", name: "spiral shell" },
      { emoji: "🦀", name: "crab" },
      { emoji: "🦞", name: "lobster" },
      { emoji: "🦐", name: "shrimp" },
      { emoji: "🦑", name: "squid" },
      // Unicode 6.0: 自然
      { emoji: "🌍", name: "earth globe europe-africa" },
      { emoji: "🌎", name: "earth globe americas" },
      { emoji: "🌏", name: "earth globe asia-australia" },
      { emoji: "🌐", name: "globe with meridians" },
      { emoji: "🗺️", name: "world map" },
      { emoji: "🗾", name: "map of japan" },
      { emoji: "🧭", name: "compass" },
      { emoji: "🏔️", name: "snow-capped mountain" },
      { emoji: "⛰️", name: "mountain" },
      { emoji: "🌋", name: "volcano" },
      { emoji: "🗻", name: "mount fuji" },
      { emoji: "🏕️", name: "camping" },
      { emoji: "🏖️", name: "beach with umbrella" },
      { emoji: "🏜️", name: "desert" },
      { emoji: "🏝️", name: "desert island" },
      { emoji: "🏞️", name: "national park" },
      { emoji: "🌲", name: "evergreen tree" },
      { emoji: "🌳", name: "deciduous tree" },
      { emoji: "🌴", name: "palm tree" },
      { emoji: "🌵", name: "cactus" },
      { emoji: "🌾", name: "sheaf of rice" },
      { emoji: "🌿", name: "herb" },
      { emoji: "☘️", name: "shamrock" },
      { emoji: "🍀", name: "four leaf clover" },
      { emoji: "🍁", name: "maple leaf" },
      { emoji: "🍂", name: "fallen leaf" },
      { emoji: "🍃", name: "leaf fluttering in wind" },
      { emoji: "🌺", name: "hibiscus" },
      { emoji: "🌻", name: "sunflower" },
      { emoji: "🌹", name: "rose" },
      { emoji: "🌷", name: "tulip" },
      { emoji: "🌼", name: "blossom" },
      { emoji: "🌸", name: "cherry blossom" },
      { emoji: "💐", name: "bouquet" },
      { emoji: "🌱", name: "seedling" },
    ],
  },
  {
    name: "旅行・場所",
    emojis: [
      // Unicode 6.0: 建物
      { emoji: "🏟️", name: "stadium" },
      { emoji: "🏛️", name: "classical building" },
      { emoji: "🏗️", name: "building construction" },
      { emoji: "🧱", name: "brick" },
      { emoji: "🏘️", name: "houses" },
      { emoji: "🏚️", name: "derelict house" },
      { emoji: "🏠", name: "house" },
      { emoji: "🏡", name: "house with garden" },
      { emoji: "🏢", name: "office building" },
      { emoji: "🏣", name: "japanese post office" },
      { emoji: "🏤", name: "post office" },
      { emoji: "🏥", name: "hospital" },
      { emoji: "🏦", name: "bank" },
      { emoji: "🏨", name: "hotel" },
      { emoji: "🏩", name: "love hotel" },
      { emoji: "🏪", name: "convenience store" },
      { emoji: "🏫", name: "school" },
      { emoji: "🏬", name: "department store" },
      { emoji: "🏭", name: "factory" },
      { emoji: "🏯", name: "japanese castle" },
      { emoji: "🏰", name: "castle" },
      { emoji: "💒", name: "wedding" },
      { emoji: "🗼", name: "tokyo tower" },
      { emoji: "🗽", name: "statue of liberty" },
      { emoji: "⛪", name: "church" },
      { emoji: "🕌", name: "mosque" },
      { emoji: "🛕", name: "hindu temple" },
      { emoji: "🕍", name: "synagogue" },
      { emoji: "⛩️", name: "shinto shrine" },
      { emoji: "🕋", name: "kaaba" },
      { emoji: "⛲", name: "fountain" },
      { emoji: "⛺", name: "tent" },
      { emoji: "🌁", name: "foggy" },
      { emoji: "🌃", name: "night with stars" },
      { emoji: "🏙️", name: "cityscape" },
      { emoji: "🌄", name: "sunrise over mountains" },
      { emoji: "🌅", name: "sunrise" },
      { emoji: "🌆", name: "cityscape at dusk" },
      { emoji: "🌇", name: "sunset" },
      { emoji: "🌉", name: "bridge at night" },
      { emoji: "♨️", name: "hot springs" },
      { emoji: "🎠", name: "carousel horse" },
      { emoji: "🎡", name: "ferris wheel" },
      { emoji: "🎢", name: "roller coaster" },
      { emoji: "💈", name: "barber pole" },
      { emoji: "🎪", name: "circus tent" },
      { emoji: "🗿", name: "moai" },
      // Unicode 6.0: 乗り物
      { emoji: "🚂", name: "locomotive" },
      { emoji: "🚃", name: "railway car" },
      { emoji: "🚄", name: "high-speed train" },
      { emoji: "🚅", name: "bullet train" },
      { emoji: "🚆", name: "train" },
      { emoji: "🚇", name: "metro" },
      { emoji: "🚈", name: "light rail" },
      { emoji: "🚉", name: "station" },
      { emoji: "🚊", name: "tram" },
      { emoji: "🚝", name: "monorail" },
      { emoji: "🚞", name: "mountain railway" },
      { emoji: "🚋", name: "tram car" },
      { emoji: "🚌", name: "bus" },
      { emoji: "🚍", name: "oncoming bus" },
      { emoji: "🚎", name: "trolleybus" },
      { emoji: "🚐", name: "minibus" },
      { emoji: "🚑", name: "ambulance" },
      { emoji: "🚒", name: "fire engine" },
      { emoji: "🚓", name: "police car" },
      { emoji: "🚔", name: "oncoming police car" },
      { emoji: "🚕", name: "taxi" },
      { emoji: "🚖", name: "oncoming taxi" },
      { emoji: "🚗", name: "automobile" },
      { emoji: "🚘", name: "oncoming automobile" },
      { emoji: "🚙", name: "sport utility vehicle" },
      { emoji: "🚚", name: "delivery truck" },
      { emoji: "🚛", name: "articulated lorry" },
      { emoji: "🚜", name: "tractor" },
      { emoji: "🏎️", name: "racing car" },
      { emoji: "🏍️", name: "motorcycle" },
      { emoji: "🛵", name: "motor scooter" },
      { emoji: "🚲", name: "bicycle" },
      { emoji: "🛴", name: "kick scooter" },
      { emoji: "🛹", name: "skateboard" },
      { emoji: "🚁", name: "helicopter" },
      { emoji: "🛸", name: "flying saucer" },
      { emoji: "✈️", name: "airplane" },
      { emoji: "🛫", name: "airplane departure" },
      { emoji: "🛬", name: "airplane arrival" },
      { emoji: "🪂", name: "parachute" },
      { emoji: "💺", name: "seat" },
      { emoji: "🚀", name: "rocket" },
      { emoji: "🛰️", name: "satellite" },
      { emoji: "🚢", name: "ship" },
      { emoji: "⛵", name: "sailboat" },
      { emoji: "🛶", name: "canoe" },
      { emoji: "🚤", name: "speedboat" },
      { emoji: "🛥️", name: "motor boat" },
      { emoji: "🛳️", name: "passenger ship" },
      { emoji: "⛴️", name: "ferry" },
      { emoji: "🚣", name: "person rowing boat" },
      { emoji: "⛽", name: "fuel pump" },
      { emoji: "🚨", name: "police car light" },
      { emoji: "🚥", name: "horizontal traffic light" },
      { emoji: "🚦", name: "vertical traffic light" },
      { emoji: "🛑", name: "stop sign" },
      { emoji: "🚧", name: "construction" },
      { emoji: "⚓", name: "anchor" },
    ],
  },
  {
    name: "活動・スポーツ",
    emojis: [
      // Unicode 6.0: 活動
      { emoji: "⚽", name: "soccer ball" },
      { emoji: "🏀", name: "basketball" },
      { emoji: "🏈", name: "american football" },
      { emoji: "⚾", name: "baseball" },
      { emoji: "🥎", name: "softball" },
      { emoji: "🎾", name: "tennis" },
      { emoji: "🏐", name: "volleyball" },
      { emoji: "🏉", name: "rugby football" },
      { emoji: "🥏", name: "flying disc" },
      { emoji: "🎱", name: "pool 8 ball" },
      { emoji: "🏓", name: "ping pong" },
      { emoji: "🏸", name: "badminton" },
      { emoji: "🥅", name: "goal net" },
      { emoji: "🏒", name: "ice hockey" },
      { emoji: "🏑", name: "field hockey" },
      { emoji: "🥍", name: "lacrosse" },
      { emoji: "🏏", name: "cricket" },
      { emoji: "🎯", name: "direct hit" },
      { emoji: "🥊", name: "boxing glove" },
      { emoji: "🥋", name: "martial arts uniform" },
      { emoji: "🎽", name: "running shirt" },
      { emoji: "🛷", name: "sled" },
      { emoji: "🥌", name: "curling stone" },
      { emoji: "🎿", name: "skis" },
      { emoji: "⛷️", name: "skier" },
      { emoji: "🏂", name: "snowboarder" },
      { emoji: "🏋️", name: "person lifting weights" },
      { emoji: "🤼", name: "people wrestling" },
      { emoji: "🤸", name: "person cartwheeling" },
      { emoji: "🤺", name: "person fencing" },
      { emoji: "⛹️", name: "person bouncing ball" },
      { emoji: "🤾", name: "person playing handball" },
      { emoji: "🏌️", name: "person golfing" },
      { emoji: "🏇", name: "horse racing" },
      { emoji: "🧘", name: "person in lotus position" },
      { emoji: "🎪", name: "circus tent" },
      { emoji: "🎭", name: "performing arts" },
      { emoji: "🎨", name: "artist palette" },
      { emoji: "🎬", name: "clapper board" },
      { emoji: "🎤", name: "microphone" },
      { emoji: "🎧", name: "headphone" },
      { emoji: "🎼", name: "musical score" },
      { emoji: "🎹", name: "musical keyboard" },
      { emoji: "🥁", name: "drum" },
      { emoji: "🎷", name: "saxophone" },
      { emoji: "🎺", name: "trumpet" },
      { emoji: "🎸", name: "guitar" },
      { emoji: "🎻", name: "violin" },
      { emoji: "🎲", name: "game die" },
      { emoji: "🎯", name: "direct hit" },
      { emoji: "🎳", name: "bowling" },
      { emoji: "🎮", name: "video game" },
      { emoji: "🎰", name: "slot machine" },
    ],
  },
  {
    name: "物・オブジェクト",
    emojis: [
      // Unicode 6.0: 物
      { emoji: "⌚", name: "watch" },
      { emoji: "📱", name: "mobile phone" },
      { emoji: "📲", name: "mobile phone with arrow" },
      { emoji: "💻", name: "laptop" },
      { emoji: "⌨️", name: "keyboard" },
      { emoji: "🖥️", name: "desktop computer" },
      { emoji: "🖨️", name: "printer" },
      { emoji: "🖱️", name: "computer mouse" },
      { emoji: "🖲️", name: "trackball" },
      { emoji: "🕹️", name: "joystick" },
      { emoji: "🗜️", name: "clamp" },
      { emoji: "💾", name: "floppy disk" },
      { emoji: "💿", name: "optical disk" },
      { emoji: "📀", name: "dvd" },
      { emoji: "📼", name: "videocassette" },
      { emoji: "📷", name: "camera" },
      { emoji: "📸", name: "camera with flash" },
      { emoji: "📹", name: "video camera" },
      { emoji: "🎥", name: "movie camera" },
      { emoji: "📽️", name: "film projector" },
      { emoji: "🎞️", name: "film frames" },
      { emoji: "📞", name: "telephone receiver" },
      { emoji: "☎️", name: "telephone" },
      { emoji: "📟", name: "pager" },
      { emoji: "📠", name: "fax machine" },
      { emoji: "📺", name: "television" },
      { emoji: "📻", name: "radio" },
      { emoji: "🔊", name: "speaker high volume" },
      { emoji: "🔉", name: "speaker medium volume" },
      { emoji: "🔈", name: "speaker low volume" },
      { emoji: "🔇", name: "speaker muted" },
      { emoji: "🔔", name: "bell" },
      { emoji: "🔕", name: "bell with slash" },
      { emoji: "📢", name: "megaphone" },
      { emoji: "📣", name: "megaphone" },
      { emoji: "📯", name: "postal horn" },
      { emoji: "🔍", name: "magnifying glass tilted left" },
      { emoji: "🔎", name: "magnifying glass tilted right" },
      { emoji: "🔮", name: "crystal ball" },
      { emoji: "🧿", name: "nazar amulet" },
      { emoji: "📿", name: "prayer beads" },
      { emoji: "💈", name: "barber pole" },
      { emoji: "🔧", name: "wrench" },
      { emoji: "🔨", name: "hammer" },
      { emoji: "⚒️", name: "hammer and pick" },
      { emoji: "🛠️", name: "hammer and wrench" },
      { emoji: "⛏️", name: "pick" },
      { emoji: "🔩", name: "nut and bolt" },
      { emoji: "⚙️", name: "gear" },
      { emoji: "🗜️", name: "clamp" },
      { emoji: "⚖️", name: "balance scale" },
      { emoji: "🦯", name: "probing cane" },
      { emoji: "🔗", name: "link" },
      { emoji: "⛓️", name: "chains" },
      { emoji: "🧰", name: "toolbox" },
      { emoji: "🧲", name: "magnet" },
      { emoji: "⚗️", name: "alembic" },
      { emoji: "🧪", name: "test tube" },
      { emoji: "🧫", name: "petri dish" },
      { emoji: "🧬", name: "dna" },
      { emoji: "🔬", name: "microscope" },
      { emoji: "🔭", name: "telescope" },
      { emoji: "📡", name: "satellite antenna" },
      { emoji: "💉", name: "syringe" },
      { emoji: "💊", name: "pill" },
      { emoji: "🩹", name: "adhesive bandage" },
      { emoji: "🩺", name: "stethoscope" },
      { emoji: "🚪", name: "door" },
      { emoji: "🛏️", name: "bed" },
      { emoji: "🛋️", name: "couch and lamp" },
      { emoji: "🚽", name: "toilet" },
      { emoji: "🚿", name: "shower" },
      { emoji: "🛁", name: "bathtub" },
      { emoji: "🧴", name: "lotion bottle" },
      { emoji: "🧷", name: "safety pin" },
      { emoji: "🧹", name: "broom" },
      { emoji: "🧺", name: "basket" },
      { emoji: "🧻", name: "roll of paper" },
      { emoji: "🧼", name: "soap" },
      { emoji: "🧽", name: "sponge" },
      { emoji: "🧯", name: "fire extinguisher" },
      { emoji: "🛒", name: "shopping cart" },
      { emoji: "🚬", name: "cigarette" },
      { emoji: "⚰️", name: "coffin" },
      { emoji: "⚱️", name: "funeral urn" },
      { emoji: "🗿", name: "moai" },
      { emoji: "🏧", name: "atm sign" },
      { emoji: "🚮", name: "litter in bin sign" },
      { emoji: "🚰", name: "potable water" },
      { emoji: "♿", name: "wheelchair symbol" },
      { emoji: "🚹", name: "mens room" },
      { emoji: "🚺", name: "womens room" },
      { emoji: "🚻", name: "restroom" },
      { emoji: "🚼", name: "baby symbol" },
      { emoji: "🚾", name: "water closet" },
      { emoji: "🛂", name: "passport control" },
      { emoji: "🛃", name: "customs" },
      { emoji: "🛄", name: "baggage claim" },
      { emoji: "🛅", name: "left luggage" },
      { emoji: "🚸", name: "children crossing" },
      { emoji: "⛔", name: "no entry" },
      { emoji: "🚫", name: "prohibited" },
      { emoji: "🚳", name: "no bicycles" },
      { emoji: "🚭", name: "no smoking" },
      { emoji: "🚯", name: "no littering" },
      { emoji: "🚱", name: "non-potable water" },
      { emoji: "🚷", name: "no pedestrians" },
      { emoji: "📵", name: "no mobile phones" },
      { emoji: "🔞", name: "no one under eighteen" },
      { emoji: "☢️", name: "radioactive" },
      { emoji: "☣️", name: "biohazard" },
      { emoji: "⬆️", name: "up arrow" },
      { emoji: "↗️", name: "up-right arrow" },
      { emoji: "➡️", name: "right arrow" },
      { emoji: "↘️", name: "down-right arrow" },
      { emoji: "⬇️", name: "down arrow" },
      { emoji: "↙️", name: "down-left arrow" },
      { emoji: "⬅️", name: "left arrow" },
      { emoji: "↖️", name: "up-left arrow" },
      { emoji: "↕️", name: "up-down arrow" },
      { emoji: "↔️", name: "left-right arrow" },
      { emoji: "↩️", name: "right arrow curving left" },
      { emoji: "↪️", name: "left arrow curving right" },
      { emoji: "⤴️", name: "right arrow curving up" },
      { emoji: "⤵️", name: "right arrow curving down" },
      { emoji: "🔃", name: "clockwise vertical arrows" },
      { emoji: "🔄", name: "counterclockwise arrows button" },
      { emoji: "🔙", name: "back arrow" },
      { emoji: "🔚", name: "end arrow" },
      { emoji: "🔛", name: "on arrow" },
      { emoji: "🔜", name: "soon arrow" },
      { emoji: "🔝", name: "top arrow" },
      { emoji: "🛐", name: "place of worship" },
      { emoji: "⚛️", name: "atom symbol" },
      { emoji: "🕉️", name: "om" },
      { emoji: "☸️", name: "wheel of dharma" },
      { emoji: "☯️", name: "yin yang" },
      { emoji: "✡️", name: "star of david" },
      { emoji: "☮️", name: "peace symbol" },
      { emoji: "☪️", name: "star and crescent" },
      { emoji: "🕎", name: "menorah" },
      { emoji: "🔯", name: "dotted six-pointed star" },
      { emoji: "♈", name: "aries" },
      { emoji: "♉", name: "taurus" },
      { emoji: "♊", name: "gemini" },
      { emoji: "♋", name: "cancer" },
      { emoji: "♌", name: "leo" },
      { emoji: "♍", name: "virgo" },
      { emoji: "♎", name: "libra" },
      { emoji: "♏", name: "scorpio" },
      { emoji: "♐", name: "sagittarius" },
      { emoji: "♑", name: "capricorn" },
      { emoji: "♒", name: "aquarius" },
      { emoji: "♓", name: "pisces" },
      { emoji: "⛎", name: "ophiuchus" },
      { emoji: "🔀", name: "shuffle tracks button" },
      { emoji: "🔁", name: "repeat button" },
      { emoji: "🔂", name: "repeat single button" },
      { emoji: "▶️", name: "play button" },
      { emoji: "⏩", name: "fast-forward button" },
      { emoji: "⏭️", name: "next track button" },
      { emoji: "⏯️", name: "play or pause button" },
      { emoji: "◀️", name: "reverse button" },
      { emoji: "⏪", name: "fast reverse button" },
      { emoji: "⏮️", name: "last track button" },
      { emoji: "🔼", name: "upwards button" },
      { emoji: "⏫", name: "double up arrow" },
      { emoji: "🔽", name: "downwards button" },
      { emoji: "⏬", name: "double down arrow" },
      { emoji: "⏸️", name: "pause button" },
      { emoji: "⏹️", name: "stop button" },
      { emoji: "⏺️", name: "record button" },
      { emoji: "⏏️", name: "eject button" },
      { emoji: "🎦", name: "cinema" },
      { emoji: "🔅", name: "dim button" },
      { emoji: "🔆", name: "bright button" },
      { emoji: "📶", name: "antenna bars" },
      { emoji: "📳", name: "vibration mode" },
      { emoji: "📴", name: "mobile phone off" },
      { emoji: "♀️", name: "female sign" },
      { emoji: "♂️", name: "male sign" },
      { emoji: "⚕️", name: "medical symbol" },
      { emoji: "♾️", name: "infinity" },
      { emoji: "♻️", name: "recycling symbol" },
      { emoji: "⚜️", name: "fleur-de-lis" },
      { emoji: "🔱", name: "trident emblem" },
      { emoji: "📛", name: "name badge" },
      { emoji: "🔰", name: "japanese symbol for beginner" },
      { emoji: "⭕", name: "heavy large circle" },
      { emoji: "✅", name: "check mark button" },
      { emoji: "☑️", name: "check box with check" },
      { emoji: "✔️", name: "check mark" },
      { emoji: "❌", name: "cross mark" },
      { emoji: "❎", name: "cross mark button" },
      { emoji: "➖", name: "minus" },
      { emoji: "➕", name: "plus" },
      { emoji: "➗", name: "division sign" },
      { emoji: "➰", name: "curly loop" },
      { emoji: "➿", name: "double curly loop" },
      { emoji: "〽️", name: "part alternation mark" },
      { emoji: "✳️", name: "eight-spoked asterisk" },
      { emoji: "✴️", name: "eight-pointed star" },
      { emoji: "❇️", name: "sparkle" },
      { emoji: "‼️", name: "double exclamation mark" },
      { emoji: "⁉️", name: "exclamation question mark" },
      { emoji: "❓", name: "question mark" },
      { emoji: "❔", name: "white question mark" },
      { emoji: "❕", name: "white exclamation mark" },
      { emoji: "❗", name: "exclamation mark" },
      { emoji: "〰️", name: "wavy dash" },
      { emoji: "💱", name: "currency exchange" },
      { emoji: "💲", name: "heavy dollar sign" },
      { emoji: "🔱", name: "trident emblem" },
      { emoji: "🔲", name: "black square button" },
      { emoji: "🔳", name: "white square button" },
      { emoji: "⚫", name: "black circle" },
      { emoji: "⚪", name: "white circle" },
      { emoji: "🔴", name: "red circle" },
      { emoji: "🔵", name: "blue circle" },
      { emoji: "🟤", name: "brown circle" },
      { emoji: "🟠", name: "orange circle" },
      { emoji: "🟡", name: "yellow circle" },
      { emoji: "🟢", name: "green circle" },
      { emoji: "🟣", name: "purple circle" },
      { emoji: "⚫", name: "black large square" },
      { emoji: "⚪", name: "white large square" },
      { emoji: "🔴", name: "red square" },
      { emoji: "🔵", name: "blue square" },
      { emoji: "🟤", name: "brown square" },
      { emoji: "🟠", name: "orange square" },
      { emoji: "🟡", name: "yellow square" },
      { emoji: "🟢", name: "green square" },
      { emoji: "🟣", name: "purple square" },
      { emoji: "⬛", name: "black large square" },
      { emoji: "⬜", name: "white large square" },
      { emoji: "◼️", name: "black medium square" },
      { emoji: "◻️", name: "white medium square" },
      { emoji: "◾", name: "black medium-small square" },
      { emoji: "◽", name: "white medium-small square" },
      { emoji: "▪️", name: "black small square" },
      { emoji: "▫️", name: "white small square" },
      { emoji: "🔶", name: "large orange diamond" },
      { emoji: "🔷", name: "large blue diamond" },
      { emoji: "🔸", name: "small orange diamond" },
      { emoji: "🔹", name: "small blue diamond" },
      { emoji: "🔺", name: "red triangle pointed up" },
      { emoji: "🔻", name: "red triangle pointed down" },
      { emoji: "💠", name: "diamond with a dot" },
      { emoji: "🔘", name: "radio button" },
      { emoji: "🔳", name: "white square button" },
      { emoji: "🔲", name: "black square button" },
    ],
  },
];

export function getEmojiByProductAndId(productId: string, emojiId: string): LineEmoji | undefined {
  return LINE_EMOJIS.find((e) => e.productId === productId && e.emojiId === emojiId);
}

// Message content structure for editing
export type MessageContentItem =
  | { type: "text"; content: string }
  | { type: "variable"; content: VariableName }
  | { type: "emoji"; productId: string; emojiId: string };

export type MessageContent = MessageContentItem[];

// Database types
// sort_order=1: buttons型, sort_order=2: text型
export type MessageTemplate = {
  id: string;
  created_at: string;
  updated_at: string;
  sort_order: 1 | 2;
  message_json:
  | {
    // sort_order=1: buttons型
    messages: Array<{
      type: "template";
      altText: string;
      template: {
        type: "buttons";
        text: string;
        emojis?: Array<{
          index: number;
          productId: string;
          emojiId: string;
        }>;
        actions: Array<{
          type: "uri";
          label: string;
          uri: string;
        }>;
      };
    }>;
  }
  | {
    // sort_order=2: text型
    messages: Array<{
      type: "text";
      text: string;
      emojis?: Array<{
        index: number;
        productId: string;
        emojiId: string;
      }>;
    }>;
  };
  is_active: boolean;
};

// Convert message content to text (for LINE API format)
export function contentToText(content: MessageContent): string {
  let text = "";
  let emojiIndex = 0;

  return content
    .map((item) => {
      if (item.type === "variable") {
        return `{${item.content}}`;
      } else if (item.type === "emoji") {
        // Insert $ marker for emoji
        const marker = "$";
        emojiIndex += text.length + marker.length;
        text += marker;
        return marker;
      } else {
        text += item.content;
        return item.content;
      }
    })
    .join("");
}

// Parse text to message content (from LINE API format with $ markers)
export function textToContent(
  text: string,
  emojis?: Array<{ index: number; productId: string; emojiId: string }>
): MessageContent {
  const content: MessageContent = [];

  // Create emoji map by index (sorted by index)
  const sortedEmojis = emojis ? [...emojis].sort((a, b) => a.index - b.index) : [];
  let emojiIndex = 0;

  // Process text character by character, handling variables, emojis, and text
  let i = 0;
  while (i < text.length) {
    // Check for emoji marker at current position
    if (text[i] === "$" && emojiIndex < sortedEmojis.length) {
      const emoji = sortedEmojis[emojiIndex];
      if (emoji.index === i) {
        content.push({
          type: "emoji",
          productId: emoji.productId,
          emojiId: emoji.emojiId,
        });
        i++;
        emojiIndex++;
        continue;
      }
    }

    // Check for variable pattern
    if (text[i] === "{") {
      const variableMatch = text.substring(i).match(/^\{(\w+)\}/);
      if (variableMatch) {
        const variableName = variableMatch[1] as VariableName;
        if (variableName in VARIABLE_PLACEHOLDERS) {
          content.push({ type: "variable", content: variableName });
          i += variableMatch[0].length;
          continue;
        }
      }
    }

    // Regular text - collect until next special character
    let textStart = i;
    while (i < text.length && text[i] !== "$" && text[i] !== "{") {
      i++;
    }
    if (i > textStart) {
      const textContent = text.substring(textStart, i);
      if (textContent) {
        // Merge with previous text item if exists
        const lastItem = content[content.length - 1];
        if (lastItem && lastItem.type === "text") {
          lastItem.content += textContent;
        } else {
          content.push({ type: "text", content: textContent });
        }
      }
    }
  }

  // If no content, add empty text
  if (content.length === 0) {
    content.push({ type: "text", content: "" });
  }

  return content;
}

// Count characters in message content
export function countCharacters(content: MessageContent): number {
  return content.reduce((count, item) => {
    if (item.type === "text") {
      return count + item.content.length;
    } else if (item.type === "variable") {
      // Variable counts as its preview value length (actual value that will be sent)
      const previewValue = PREVIEW_VALUES[item.content] || `{${item.content}}`;
      return count + previewValue.length;
    } else {
      // Emoji counts as 1 character ($ marker)
      return count + 1;
    }
  }, 0);
}

// Get used variables from content
export function getUsedVariables(content: MessageContent): VariableName[] {
  const used = new Set<VariableName>();
  content.forEach((item) => {
    if (item.type === "variable") {
      used.add(item.content);
    }
  });
  return Array.from(used);
}

// Check if variable can be inserted (not already used, and date variables are exclusive)
export function canInsertVariable(
  content: MessageContent,
  variableName: VariableName
): boolean {
  const used = getUsedVariables(content);

  // Check if already used
  if (used.includes(variableName)) {
    return false;
  }

  // Check date variable exclusivity
  if (variableName === "reservation_date" && used.includes("reservation_date_md")) {
    return false;
  }
  if (variableName === "reservation_date_md" && used.includes("reservation_date")) {
    return false;
  }

  return true;
}

export const RESERVATION_CHANGE_BUTTON_LABEL = "予約を変更";
export const RESERVATION_CANCEL_BUTTON_LABEL = "予約をキャンセル";

// Convert message content to LINE API format
// sort_orderに応じて異なる型を返す
export function contentToLineMessage(
  content: MessageContent,
  altText: string,
  sortOrder: 1 | 2
): MessageTemplate["message_json"] {
  // Build text with $ markers for emojis
  let text = "";
  const emojis: Array<{ index: number; productId: string; emojiId: string }> = [];

  content.forEach((item) => {
    if (item.type === "text") {
      text += item.content;
    } else if (item.type === "variable") {
      text += `{${item.content}}`;
    } else if (item.type === "emoji") {
      // Insert $ marker and record emoji position
      emojis.push({
        index: text.length,
        productId: item.productId,
        emojiId: item.emojiId,
      });
      text += "$";
    }
  });

  // sort_order=1: buttons型。変更・キャンセルは常にこの2つ
  if (sortOrder === 1) {
    const actions = [
      {
        type: "uri" as const,
        label: RESERVATION_CHANGE_BUTTON_LABEL,
        uri: "{change_url}",
      },
      {
        type: "uri" as const,
        label: RESERVATION_CANCEL_BUTTON_LABEL,
        uri: "{cancel_url}",
      },
    ];

    return {
      messages: [
        {
          type: "template",
          altText,
          template: {
            type: "buttons",
            text,
            emojis: emojis.length > 0 ? emojis : undefined,
            actions,
          },
        },
      ],
    };
  }

  // sort_order=2: text型
  if (sortOrder === 2) {
    return {
      messages: [
        {
          type: "text",
          text,
          emojis: emojis.length > 0 ? emojis : undefined,
        },
      ],
    };
  }

  // フォールバック（通常は到達しない）
  throw new Error(`Invalid sort_order: ${sortOrder}`);
}

// Convert LINE API format to message content
export function lineMessageToContent(
  messageJson: MessageTemplate["message_json"],
  sortOrder: 1 | 2
): {
  content: MessageContent;
  altText: string;
} {
  const message = messageJson.messages[0];
  if (!message) {
    throw new Error("Invalid message format: no messages");
  }

  // sort_order=1: buttons型。保存済みが text のときは本文だけ読む
  if (sortOrder === 1) {
    if (message.type === "text") {
      return {
        content: textToContent(message.text, message.emojis),
        altText: "予約確定",
      };
    }
    if (message.type !== "template" || message.template.type !== "buttons") {
      throw new Error("Invalid message format: expected buttons template");
    }
    return {
      content: textToContent(message.template.text, message.template.emojis),
      altText: message.altText,
    };
  }

  // sort_order=2: text型
  if (sortOrder === 2) {
    if (message.type !== "text") {
      throw new Error("Invalid message format: expected text message");
    }
    const content = textToContent(message.text, message.emojis);

    return {
      content,
      altText: "", // text型にはaltTextがない
    };
  }

  throw new Error(`Invalid sort_order: ${sortOrder}`);
}

// Database operations
export async function getMessageTemplates(): Promise<MessageTemplate[]> {
  const templates = await selectFromTable<MessageTemplate>("line_message_templates", {
    order: { column: "sort_order", ascending: true },
  });
  return templates || [];
}

export async function getMessageTemplate(id: string): Promise<MessageTemplate | null> {
  const templates = await selectFromTable<MessageTemplate>("line_message_templates", {
    where: { id },
    limit: 1,
  });
  return templates && templates.length > 0 ? templates[0] : null;
}

export async function createMessageTemplate(
  sortOrder: number,
  messageJson: MessageTemplate["message_json"],
  isActive: boolean = false
): Promise<MessageTemplate> {
  const result = await insertIntoTable<MessageTemplate>("line_message_templates", {
    sort_order: sortOrder,
    message_json: messageJson,
    is_active: isActive,
  });
  if (!result) {
    throw new Error("Failed to create template");
  }
  return result;
}

export async function updateMessageTemplate(
  id: string,
  updates: Partial<{
    sort_order: number;
    message_json: MessageTemplate["message_json"];
    is_active: boolean;
  }>
): Promise<MessageTemplate> {
  const result = await updateTable<MessageTemplate>("line_message_templates", updates, {
    id,
  });
  if (!result || result.length === 0) {
    throw new Error("Failed to update template");
  }
  return result[0];
}

export async function setTemplateActive(
  sortOrder: number,
  isActive: boolean
): Promise<void> {
  // First, deactivate all templates with the same sort_order
  await updateTable<MessageTemplate>(
    "line_message_templates",
    { is_active: false },
    { sort_order: sortOrder }
  );

  // Then activate the target template if needed
  if (isActive) {
    // Find template with this sort_order
    const templates = await selectFromTable<MessageTemplate>("line_message_templates", {
      where: { sort_order: sortOrder },
      limit: 1,
    });
    if (templates && templates.length > 0) {
      await updateTable<MessageTemplate>(
        "line_message_templates",
        { is_active: true },
        { id: templates[0].id }
      );
    }
  }
}

// Preview values for display
export const PREVIEW_VALUES: Record<VariableName, string> = {
  user_name: "山田",
  line_display_name: "⛰️だ💐こ",
  reservation_date: "12月20日",
  reservation_date_md: "12月20日",
  reservation_time: "15:00",
  treatment_name: "ジェルネイル",
  treatment_quantity: "60分",
  treatment_price: "5,000",
  cancel_url: "", // Will be generated dynamically
  change_url: "", // Will be generated dynamically
};

// Generate preview URLs for cancel_url and change_url
function generatePreviewUrls(): { cancel_url: string; change_url: string } {
  const dummyReservationId = "00000000-0000-0000-0000-000000000000";
  const dummyToken = "preview-token-12345678-1234-1234-1234-123456789012";
  const query = `token=${encodeURIComponent(dummyToken)}`;
  const liffId = process.env.NEXT_PUBLIC_RESERVE_LIFF_ID?.trim();
  if (liffId && !liffId.includes("/") && !liffId.includes(" ")) {
    return {
      cancel_url: `https://liff.line.me/${liffId}/${dummyReservationId}/cancel?${query}`,
      change_url: `https://liff.line.me/${liffId}/${dummyReservationId}/change?${query}`,
    };
  }

  const baseUrl = typeof window !== "undefined"
    ? window.location.origin
    : "https://your-app.vercel.app";

  return {
    cancel_url: `${baseUrl}/reserve/${dummyReservationId}/cancel?${query}`,
    change_url: `${baseUrl}/reserve/${dummyReservationId}/change?${query}`,
  };
}

// Replace variables in content with preview values
export function replaceVariablesForPreview(content: MessageContent): string {
  // Generate preview URLs dynamically
  const previewUrls = generatePreviewUrls();

  return content
    .map((item) => {
      if (item.type === "variable") {
        // Special handling for URL variables
        if (item.content === "cancel_url") {
          return previewUrls.cancel_url;
        }
        if (item.content === "change_url") {
          return previewUrls.change_url;
        }
        return PREVIEW_VALUES[item.content] || `{${item.content}}`;
      } else if (item.type === "emoji") {
        const emoji = getEmojiByProductAndId(item.productId, item.emojiId);
        return emoji ? emoji.emoji : "$";
      }
      return item.content;
    })
    .join("");
}

