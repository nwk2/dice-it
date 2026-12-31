// Every square type, every card and the board shapes. Shared by the server (rules) and the phones (display).
//
// In card text: {B} the bride, {P} whose turn it is, {R} a random other player,
// {1} {2} {4} that many sips (fewer on the Light pour).
// Flags after "|":
//   spicy   only on the second half of the board, and only if the host left spicy cards on
//   jo      only when the bride is the one who landed      notjo   never when the bride landed
//   reg     Regular pour only                              race    needs someone else still playing
//   pick    trivia answered with two buttons              long    trivia that asks for a summary
//   s20     shows a 20-second timer                        do=...  what a twist card does

export const TYPES = {
  truth: { name: 'Truth', title: 'Truth or sip', icon: 'speech', shade: 0, how: 'Answer, or take {2}.' },
  dare: { name: 'Dare', title: 'Dare or sip', icon: 'flame', shade: 3, how: 'Do it, or take {2}.' },
  never: { name: 'Never', title: 'Never have I ever', icon: 'cross', shade: 2, how: 'Done it? Take {1}.' },
  likely: { name: 'Likely', title: 'Most likely to', icon: 'point', shade: 4, how: 'Everyone points on three. Most fingers takes {2}.' },
  bomb: { name: 'Bomb', title: 'Time bomb', icon: 'bomb', shade: 5, how: 'Say one out loud, then pass the bomb. Holding it when it blows? Take {2}.' },
  trivia: { name: 'Trivia', title: 'How well do you know the bride?', icon: 'quiz', shade: 1, how: 'Wrong? Take {1}. Right? {B} drinks. If {B} lands here, everyone else answers.' },
  duel: { name: 'Duel', title: 'Duel', icon: 'swords', shade: 3, how: 'Loser takes {2}.' },
  drink: { name: 'Drink', title: 'Bottoms up', icon: 'cheers', shade: 2, how: 'Somebody’s drinking.' },
  twist: { name: 'Twist', title: 'Plot twist', icon: 'twist', shade: 4, how: 'The board shakes things up.' },
  spin: { name: 'Spin', title: 'Spin the bottle', icon: 'bottle', shade: 1, how: 'Whoever it points at takes {2}.' },
  photo: { name: 'Photo', title: 'Photo time', icon: 'camera', shade: 0, how: 'Nobody drinks.' },
  rule: { name: 'Rule', title: 'House rule', icon: 'scroll', shade: 5, how: 'Pick a rule or write your own. It lasts two rounds. Break it and take {1}.' },
  start: { name: 'Start', title: 'Start', icon: 'cheers', shade: 3, how: 'Everyone drinks, and the bride makes a toast.' },
  finish: { name: 'Finish', title: 'Finish', icon: 'crown', shade: 3, how: 'The bride makes the final toast, and everyone drinks.' },
};

const RAW = {
  truth: [
    'What was your honest first impression of {B}’s other half?|notjo',
    'What’s the pettiest reason you’ve stopped seeing someone?',
    'Who in this room would you trust to plan your wedding? Who would you ban?',
    'What’s the worst gift you’ve given, and did they ever find out?',
    'What’s a lie you told to get out of plans with someone in this room?',
    'Read out the last thing you searched on your phone.',
    'What’s your most embarrassing celebrity crush?',
    'What song makes you think of an ex?',
    'What’s one thing {B} does that you’d never let anyone else get away with?|notjo',
    'Show the last photo you took of {B} and tell the story behind it.|notjo',
    'Which wedding guest are you most worried about?|jo',
    'When did you know this was the one? Thirty seconds, no clichés.|jo|s30',
    'What’s the worst date you’ve been on? Full details.|spicy',
    'Describe your best kiss without saying who it was.|spicy',
    'What’s the boldest message you’ve ever sent?|spicy',
    'What’s your biggest turn-off that everyone else finds normal?|spicy',
    'Where’s the riskiest place you’ve made out with someone?|spicy',
    'What’s a dating app story this group hasn’t heard?|spicy',
  ],
  dare: [
    'Pyjama runway: strut across the room like it’s fashion week.',
    'Do your best Langkawi fire-show move. Sound effects required.',
    'Sing the chorus of a love song to {R}. Hold eye contact.',
    'Give a 20-second wedding speech as {B}’s most dramatic auntie.|s20',
    'Let {R} redo your hair. It stays until your next turn.',
    'Speak in a posh accent until your next turn.',
    'Do your best impression of someone here. The group must guess who.',
    'Propose to {R} with the nearest object as the ring.',
    'Sell the room your drink as if it costs $500 a glass.',
    'Record a voice note from the whole group for {B}’s other half.',
    'Give {B} a shoulder massage. She has earned it.|notjo',
    'Give {B} a real compliment. If the group says it’s generic, take the sips.|notjo',
    'Say something lovely about every person here in under 30 seconds.|jo|s30',
    'Slow dance with {R}.|spicy',
    'Say “pass the soy sauce” to {R} as seductively as you can.|spicy',
    'Give a pillow the kiss of its life.|spicy',
    'Let the group write your next dating app bio. Read it out with pride.|spicy',
    'Give the room your best hen-night dancer entrance.|spicy',
  ],
  never: [
    'Never have I ever cried at a wedding.',
    'Never have I ever missed a flight.',
    'Never have I ever pretended to like a gift.',
    'Never have I ever stalked a friend’s ex online.',
    'Never have I ever been locked out of a hotel room.',
    'Never have I ever sent a message to the person it was about.',
    'Never have I ever faked being sick to skip work.',
    'Never have I ever sent food back at a restaurant.',
    'Never have I ever got back with an ex.',
    'Never have I ever fallen asleep on a night out.',
    'Never have I ever kissed someone and regretted it straight away.|spicy',
    'Never have I ever snuck someone in or out of a room.|spicy',
    'Never have I ever had a holiday fling.|spicy',
    'Never have I ever forgotten the name of someone I kissed.|spicy',
    'Never have I ever dated two people at once.|spicy',
    'Never have I ever been walked in on.|spicy',
  ],
  likely: [
    'Most likely to cry first at the wedding.',
    'Most likely to lose the ring.',
    'Most likely to catch the bouquet by force.',
    'Most likely to be late to her own wedding.',
    'Most likely to give a speech nobody asked for.',
    'Most likely to still be dancing at 3am.',
    'Most likely to order for the table and get it wrong.',
    'Most likely to become a bridezilla.',
    'Most likely to befriend the hotel staff.',
    'Most likely to say “one last drink” and mean four.',
    'Most likely to flirt with a groomsman.|spicy',
    'Most likely to text an ex tonight.|spicy',
    'Most likely to elope in Vegas.|spicy',
    'Most likely to have a secret nobody here knows.|spicy',
    'Most likely to kiss a stranger on holiday.|spicy',
    'Most likely to have the wildest dating history.|spicy',
  ],
  bomb: [
    'Things at a wedding', 'Pizza toppings', 'Things in this hotel room', 'Songs about love', 'Cocktails',
    'Hawker centre dishes', 'Excuses for being late', 'Places for a honeymoon', 'Things {B} says all the time',
    'Famous couples', 'Words that rhyme with “bride”', 'Things in a handbag', 'Brands of make-up', 'Islands',
    'Pet names for a partner|spicy', 'Reasons to swipe left|spicy', 'Things you’d never say on a first date|spicy',
    'Excuses to leave a bad date|spicy',
  ],
  trivia: [
    'What’s {B}’s order at a bubble tea or matcha shop?',
    'How does {B} take her steak?',
    'What was {B}’s first impression of her other half?',
    'Who said “I love you” first?|pick',
    'Where was their first date?',
    'What’s {B}’s most-used emoji?',
    'What food can {B} not stand?',
    'What’s {B}’s biggest pet peeve at home?',
    'Which celebrity would {B} leave the wedding for?',
    'What would {B} save first in a fire?',
    'What was {B}’s dream job as a kid?',
    'Who’s the messier one in the relationship?|pick',
    'What’s {B}’s go-to karaoke song?',
    'How long does {B} really take to get ready?',
    'Who made the first move?|spicy|pick',
    'What’s the first thing {B} found attractive about her other half?|spicy',
    'How many people here has {B} told about their first kiss?|spicy',
    'What’s {B}’s worst dating story before the one?|spicy|long',
  ],
  duel: [
    'Rock, paper, scissors. Best of three.',
    'Staring contest. First to blink or laugh loses.',
    'Thumb war. The group counts you in.',
    'Balance on one leg, eyes closed. First foot down loses.',
    'Pillow fight. Ten seconds, no mercy. The group picks the loser.|s10',
    'Say the alphabet backwards from M. First to slip loses.',
    'Best catwalk pose on the count of three. The group picks the loser.',
    'Make each other laugh. No touching.',
    'Name dishes back and forth, no seafood allowed. First to stall loses.',
    'Arm wrestle.',
    'Flip a coaster or phone case. First to land it wins.',
    'Worst pick-up line wins. The group picks the loser.|spicy',
    'Hold eye contact and trade compliments. First to crack loses.|spicy',
    'Best fake flirty phone call. The group picks the loser.|spicy',
  ],
  drink: [
    'Cheers! Everyone drinks. Glasses in the middle, eyes on {B}. {1}.',
    'Power move. Hand out {4} however you like.',
    'Everyone drinks except {P}. Enjoy the view. {1}.',
    '{P} and {R} drink together, arms linked. {2}.',
    'Phones down. Last to put theirs in the middle drinks. {2}.',
    'Floor is lava. Last with their feet up drinks. {2}.',
    'Steak check: how do you like it? Rare 1 sip, medium 2, well done 3. Jake’s is judging.|reg',
    'Everyone born in the same month as someone here drinks. No matches? {P} drinks. {1}.',
    'Waterfall. {P} starts, then around the circle. Stop only when the person before you stops. {2}.|reg',
    'One shot, or 3 sips. {P} chooses.|reg',
  ],
  twist: [
    'The limo’s here. Move forward 3.|do=forward3',
    'Lost a heel. Go back 2.|do=back2',
    'Swap places with {R}.|do=swap|race',
    'Swap places with whoever’s in the lead. Already leading? Swap with last place.|do=lead|race',
    'Caught the bouquet! Keep it. Next time you drink, throw it and someone else drinks instead.|do=bouquet',
    'Bouquet toss! It’s yours. Throw it the next time you’re told to drink.|do=bouquet',
    'Party bus. Everyone else moves forward 1.|do=bus|race',
    'You’re on fire. Roll again.|do=again',
    'Pick a sip sister. When one of you drinks, so does the other, until someone picks a new pair.|do=sister',
    'Selfie time. {B} picks the pose, everyone’s in it. No drinks.',
    'Dance break. Music up, everyone in.',
    'Matcha break. Everyone gets a breather, {P} moves forward 1.|do=forward1',
  ],
  spin: [
    'Whoever it points at drinks.',
    'Whoever it points at drinks while everyone sings their name.',
    'Whoever it points at drinks, then picks the next song.',
    'Whoever it points at drinks, then gives {B} some marriage advice.',
    'Whoever it points at drinks with their eyes closed.',
    'Whoever it points at drinks, then does a victory lap of the room.',
    'Whoever it points at drinks, then names their last crush.|spicy',
    'Whoever it points at drinks, then rates their last kiss out of ten.|spicy',
    'Whoever it points at drinks, then blows {P} a kiss.|spicy',
  ],
  photo: [
    'Balcony or window selfie with {B}. Golden-hour energy, whatever the hour.',
    'Group photo, but everyone copies {B}’s signature pose.',
    'Recreate an album cover. {P} directs.',
    'Everyone looks shocked at {B}’s ring. Take the photo.',
    'Worst angle selfie, everyone in. It goes in the wedding slideshow.',
    '{P} and {R}, pose like it’s your engagement shoot.',
    'Shoot a five-second slow-motion video of everyone clinking glasses.',
    'Charlie’s Angels pose. {B} is in the middle.',
  ],
  rule: [
    'No saying “wedding”, “bride” or “husband”.',
    'No first names. Nicknames only.',
    'Pinkies up when you drink.',
    'Drink with your weaker hand.',
    'Compliment {B} before every sip.',
    'No swearing.',
    'No pointing.',
    'No touching your phone unless it’s your turn.',
    'Say everything {P} says in a posh accent.',
    'Question Queen: answer any question from {P} and you drink.',
    'Thumb Queen: when {P} puts a thumb down, last to copy drinks.',
    'Statue Queen: when {P} freezes, last to freeze drinks.',
    'Clink with someone before you drink.',
    'No crossing your legs or arms.',
    'Refer to {B} as “Your Majesty”.',
    'No saying “drink”, “sip” or “shot”.',
  ],
};
export const CARDS = Object.fromEntries(Object.entries(RAW).map(([type, list]) => [type, list.map((raw) => {
  const [text, ...flags] = raw.split('|');
  const card = { text, rival: text.includes('{R}') || type === 'duel' };
  for (const f of flags) {
    if (/^s\d+$/.test(f)) card.secs = +f.slice(1);
    else if (f.startsWith('do=')) card.do = f.slice(3);
    else card[f] = true;
  }
  return card;
})]));

const sips = (n, light) => { const k = light ? (n === 4 ? 2 : 1) : n; return `${k} ${k === 1 ? 'sip' : 'sips'}`; };
export function fill(text, game, { player, rival } = {}) {
  const name = (id, other) => game.players.find((p) => p.id === id)?.name ?? other;
  return text.replace(/\{(\w)\}/g, (_, k) => (k === 'B' ? name(game.brideId, 'the bride')
    : k === 'P' ? name(player, 'the player') : k === 'R' ? name(rival, 'someone') : sips(+k, game.pour === 'light')));
}

// How many squares of each type go on each board. Start and Finish make up the rest.
export const MIX = {
  30: { truth: 3, dare: 3, never: 3, likely: 3, trivia: 3, bomb: 3, duel: 2, twist: 2, drink: 2, spin: 2, rule: 1, photo: 1 },
  45: { truth: 5, dare: 5, never: 4, likely: 4, trivia: 4, bomb: 4, duel: 4, twist: 4, drink: 3, spin: 3, rule: 2, photo: 1 },
  60: { truth: 6, dare: 6, never: 6, likely: 6, trivia: 6, bomb: 5, duel: 5, twist: 5, drink: 4, spin: 4, rule: 3, photo: 2 },
};
export const SIZES = [30, 45, 60];
export const BRIDE_RULE = 7; // the bride always makes the rule on this square

// Spiral shapes, measured in squares: [width, height, centre panel x, y, w, h]
export const SHAPES = {
  30: { tall: [6, 8, 1.28, 1.28, 2.16, 4.16], wide: [8, 6, 1.28, 1.28, 5.44, 2.16] },
  45: { tall: [7, 9, 2.56, 2.56, 1.88, 3.88], wide: [9, 7, 2.56, 2.56, 3.88, 1.88] },
  60: { tall: [8, 11, 2.56, 2.56, 2.88, 4.6], wide: [11, 8, 2.56, 2.56, 5.88, 1.6] },
};

// Who a "swap" twist would swap you with
export function swapWith(game, player, card) {
  const others = game.players.filter((p) => !p.place && p.id !== player.id);
  if (card.do === 'swap') return others.find((p) => p.id === game.card?.rival);
  const by = [...others].sort((a, b) => b.pos - a.pos);
  return by[0] && by[0].pos > player.pos ? by[0] : by.at(-1);
}

export const TOKENS = ['ring', 'heart', 'flute', 'crown', 'bow', 'cherry', 'star', 'cake', 'lipstick', 'disco', 'shades', 'lips'];
export const MAX_PLAYERS = TOKENS.length;
