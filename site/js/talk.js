// Hypechess — whoever sits opposite you has something to say (AGPL-3.0-or-later)
// They answer to what happens on the board: what you take, what you leave, whom you accuse. Never more than one short sentence, and
// never the same one twice in a row. {p} is a kind of piece.
import { h } from './util.js';
import { face } from './cast.js';
import { FOES } from './foes.js';
import { babble } from './sound.js';
import { calm } from './feel.js';

const NAME = ['pawn', 'knight', 'bishop', 'rook', 'queen', 'king'];
// first: the very first game of Traitor, against the Pawn. It explains the game by not keeping anything to itself
const FIRST = {
  hello: ['Hi! Pick one of my pieces. It will work for you. I already picked one of yours.'], pick: ['A new day! We both pick again. That’s the rule.'], took: ['Oh no. When you take one, it talks. Now you know that one of yours is loyal.', 'He talked too, didn’t he?'],
  eve: ['It gets dark soon. I shouldn’t tell you this, but I picked a {p}.'], dusk: ['It’s night! Now yours can take one of mine. Please don’t.'], betrayed: ['It worked! Your own {p}! Sorry.'],
};
const SAY = {
  pawn: {
    hello: ['Hi! I’m new. Are you new too?', 'I know all the rules. Most of them.'], won: ['You again! I practised. A little.', 'This time I have a plan. Move forward.'], lost: ['I won last time. I told everybody.', 'Again? Okay! I liked winning.'],
    pick: ['Pick one of mine. I won’t look.', 'I picked one of yours. I like it already.', 'A new day! Who will it be?'], took: ['Hey, I knew that one.', 'Ouch. He was nice.', 'That was my friend.'], big: ['Not her! Who do I look up to now?', 'We only had one of those!'],
    lost1: ['Did I just take that? I did!', 'Sorry. Are you sad?', 'I got one! Did you see?'], doubt: ['You could have taken my {p}. That’s kind of you.', 'You left my {p} alone. Thank you!'], hint: ['I picked a {p}. Oh. Was that a secret?', 'I really like your {p}s. No reason.', 'I’m not allowed to say that it’s a {p}.'], eve: ['It’s getting dark.'], dusk: ['It’s dark. I don’t like the dark.', 'Somebody hold my hand.'],
    betrayed: ['It worked! It actually worked!', 'Your {p} is my friend now.'], struck: ['My own {p}? Why?', 'But we had lunch together!'], caughtme: ['How did you know? Did I say something?', 'You found it! How?'], wrongyou: ['No, not that one! Poor thing.', 'Oh. That one really liked you.'], accuse: ['Is it you, {p}?'], caughtyou: ['I found it! Me!'], wrongme: ['Oops. Come back?'],
    check: ['Check! Is that how you say it?', 'Check? Check!'], checked: ['Our king! Somebody do something!', 'Is he okay?'], prize: ['I took a QUEEN. Me!', 'Is this what queens feel like?'], even: ['Nobody won? So we both did!', 'A draw! Friends?'],
    peace: ['Only a few of us left. Now we all know each other.'], loss: ['One day I’ll be a queen. You’ll see.', 'I got further than last time!', 'Can we play again?'], win: ['I won? I WON!', 'Wait until the others hear this.'], idle: ['Are you still there?', 'I can count to ten while I wait.'],
  },
  rook: {
    hello: ['Let’s go. Straight ahead.', 'Talk later. Move now.'], won: ['Again. Now.', 'You got around me. Won’t happen twice.'], lost: ['Straight ahead wins. Told you.', 'Same again? Fine by me.'],
    pick: ['Done. Hurry up.', 'Picked. That took me a second.', 'Next one. Quick.'], took: ['So what. I have more.', 'Fine. Next.', 'That was only the paint.'], big: ['That one was holding up the roof.', 'Now I’m angry.'],
    lost1: ['Through the wall.', 'It was in the way.', 'Straight line. Gone.'], doubt: ['You didn’t take my {p}. Slow.', 'My {p} was right there. What are you waiting for?'], eve: ['Is it night yet?', 'Come on. Get dark.', 'I hate waiting.'], dusk: ['Finally.', 'Now!'],
    betrayed: ['Why wait?', 'First chance, first strike.', 'Your {p} knows a good boss.'], struck: ['My {p}? I’ll brick that hole up later.', 'A crack in my own wall.'], caughtme: ['Fine. I would have used it anyway.', 'I was about to!'], wrongyou: ['Ha. You’re breaking your own wall.', 'Keep going. Saves me the work.'], accuse: ['You, {p}. Out.'], caughtyou: ['Found the crack.'], wrongme: ['Whatever. Moving on.'],
    check: ['Check. Move.', 'Knock knock.'], checked: ['You call that a check?', 'Get off my lawn.'], prize: ['Queen’s gone. Roof’s next.', 'Bigger they are.'], even: ['Stuck. Great.', 'Wall against wall.'],
    peace: ['No more secrets. Just walls.'], loss: ['I should have waited. No. Never mind.', 'You went around. That’s not fair.'], win: ['Straight through.', 'Told you. Straight ahead.'], idle: ['Move.', 'I’m growing moss here.'],
  },
  king: {
    hello: ['Who sent you?', 'Sit where I can see you.'], won: ['You. I knew you’d come back.', 'I changed all the locks.'], lost: ['I survived you once.', 'Still alive. No thanks to my people.'],
    pick: ['One of mine is already yours. I can feel it.', 'Don’t look at my {p} like that.', 'I hardly slept. Did you?'], took: ['He knew too much anyway.', 'That’s what they get for leaving me alone.'], big: ['The queen! Did she know something?', 'Who protects me now?'],
    lost1: ['One less to worry about.', 'That one was staring at me.'], doubt: ['Why didn’t you take my {p}? What are you two up to?', 'You left my {p} alone. Interesting. Very interesting.', 'My {p} was free, and you smiled at it.'], eve: ['They’re whispering. I can hear them.', 'Lock the doors. All of them.'], dusk: ['Nobody stands behind me!', 'Something moved.'],
    betrayed: ['Now you know how I feel.', 'See? You can’t trust anybody.'], struck: ['My own {p}! I said so! Nobody listens!', 'I knew it. I always knew it.'], caughtme: ['They got to you too? It’s everywhere.', 'My only friend. Gone.'], wrongyou: ['Good. Now you’re doing it too.', 'Better safe than sorry.'], accuse: ['You. {p}. I saw how you looked at me.', 'It’s the {p}. It’s always the {p}.', 'Guards! Take the {p}!'], caughtyou: ['I KNEW it!', 'Ha! And they call me crazy.'], wrongme: ['So it wasn’t him. Well. He looked like it.', 'Innocent? Nobody is innocent.', 'I’ll write to his family.'],
    check: ['How does it feel? Check.', 'Now you know what every day is like for me.'], checked: ['Not me! Not me!', 'I knew it! They’re here!'], prize: ['Your queen? She was coming for me. I saw it.', 'One danger less. Many to go.'], even: ['Nobody died today. Good.', 'We both live. Suspicious.'],
    peace: ['Alone at last.'], loss: ['They were all in on it.', 'Betrayed. Again.'], win: ['Trust nobody. It works.', 'I sleep better now. A little.'], idle: ['What are you planning?', 'You’re too quiet.'],
  },
  knight: {
    hello: ['You won’t see me coming. Nobody does.', 'Two steps, one to the side. Ready?'], won: ['You took a shortcut last time.', 'I’ve been around the corner since.'], lost: ['You looked where I was. Look where I’ll be.', 'Same corner as last time?'],
    pick: ['Whatever you pick, I like your taste.', 'Great minds think alike.', 'Oh, good choice. Very good choice.'], took: ['He jumped the wrong way.', 'A straight answer. How boring.'], big: ['That one I’ll miss.', 'I didn’t see that. That’s new.'],
    lost1: ['Around the corner.', 'Didn’t see that, did you?', 'Over your head.'], doubt: ['You left my {p} alone. I wonder why.', 'My {p} was free. You jumped over it.'], eve: ['Think about it from my side.', 'We’re not so different, you and I.', 'If I were you… well, I am.'], dusk: ['A jump in the dark. My favourite.', 'Now it gets good.'],
    betrayed: ['Funny. You’d have done the same.', 'Your {p} jumped to my side.'], struck: ['Same idea as me. A bit faster.', 'My {p}! Nicely done.'], caughtme: ['You think like me. That’s annoying.', 'Around the corner, and there you were.'], wrongyou: ['Wrong corner.', 'Not that one. Look closer to home.'], accuse: ['One step, one step, and it’s you, {p}.'], caughtyou: ['I knew it because I’d have picked it too.'], wrongme: ['Jumped to a conclusion. Happens.'],
    check: ['Check. From the side.', 'You didn’t look over there, did you?'], checked: ['Cute.', 'I was leaving anyway.'], prize: ['Your queen looked left. I came from the right.', 'She never looks up.'], even: ['We met in the middle.', 'You went where I went.'],
    peace: ['No more corners. Pity.'], loss: ['I jumped. You were already there.', 'You saw me coming. How?'], win: ['Around you, over you, past you.', 'You never look to the side.'], idle: ['Take your time. I’m two moves away.', 'I can see you thinking.'],
  },
  queen: {
    hello: ['You may begin.', 'I hope you’re better than the last one.'], won: ['We shall not speak of last time.', 'I had a headache that day.'], lost: ['Back for more? Of course.', 'You’re persistent. I’ll allow it.'],
    pick: ['I’ve chosen someone worthy.', 'Choose well. I did.'], took: ['Keep it. I have staff.', 'He was nobody.', 'I never liked his shoes.'], big: ['How dare you.', 'You will regret that.'],
    lost1: ['That belonged to me already.', 'Thank you. You may go on.', 'Mine.'], doubt: ['You refuse my {p}? Rude.', 'My {p} not good enough for you?'], eve: ['I don’t get up for less than a rook.', 'My traitor has standards.'], dusk: ['Candles, please.', 'The night suits me.'],
    betrayed: ['Only the best.', 'I told you: nothing less.'], struck: ['My own {p}. The disrespect.', 'I raised that {p}!'], caughtme: ['You have manners after all. Fine.', 'It was beneath me anyway.'], wrongyou: ['How common.', 'Please continue. This is delightful.'], accuse: ['{p}. You disappoint me.'], caughtyou: ['I can smell a liar.'], wrongme: ['It had to go anyway.'],
    check: ['Check. Do sit down.', 'Your king may kneel.'], checked: ['You dare.', 'How tiresome.'], prize: ['There can only be one.', 'She wore it better? No.'], even: ['I let you live.', 'I accept your surrender. A draw, then.'],
    peace: ['Hardly anyone left worth talking to.'], loss: ['I was bored anyway.', 'Enjoy it. It won’t happen often.'], win: ['As expected.', 'You may bow.'], idle: ['I’m not used to waiting.', 'Shall I ring for somebody?'],
  },
  bishop: {
    hello: ['I never lie. That’s the first thing you should know.', 'You can trust me. Everybody says so.'], won: ['I let you win. Honestly.', 'I don’t remember last time. Really.'], lost: ['That was luck. No, it wasn’t.', 'I felt terrible about winning.'],
    pick: ['I picked your weakest piece. Truly.', 'I haven’t picked anybody. I swear.', 'I picked one without looking.'], took: ['That doesn’t hurt at all.', 'I wanted you to take that.'], big: ['I planned that.', 'Never needed her.'],
    lost1: ['I didn’t want it, really.', 'It fell into my hands.', 'An accident. I promise.'], doubt: ['You left my {p}. I noticed nothing.', 'My {p}? No idea what you mean.'], hint: ['Between us: it’s one of your {p}s.', 'You want the truth? It’s a {p}.', 'I shouldn’t say it. A {p}. There.'], eve: ['I have nothing to hide.'], dusk: ['Nothing bad ever happens at night.', 'Sleep well. You’re perfectly safe.'],
    betrayed: ['I’m as surprised as you are.', 'Your {p}? I’ve never met him.'], struck: ['I saw that coming. I did.', 'My {p} told me about it first.'], caughtme: ['That was not my traitor. Okay, it was.', 'Fine. That one was true.'], wrongyou: ['So close. Not really.', 'You were right to do that. Trust me.'], accuse: ['Forgive me, {p}.'], caughtyou: ['It takes one to know one.'], wrongme: ['He confessed. To me. In private.'],
    check: ['That’s not a check. Okay, it is.', 'Your king is perfectly safe.'], checked: ['I’m perfectly calm.', 'I wanted that.'], prize: ['I had no idea she was there.', 'Your queen? She left on her own.'], even: ['I was winning. Ask anybody.', 'A draw. Just as I said.'],
    peace: ['I’ll miss our honest talks.'], loss: ['I won, if you look at it from the side.', 'I’m happy for you. No, I am.'], win: ['I’m sorry for you. I’m not.', 'I take no pleasure in this.'], idle: ['I enjoy waiting.', 'I’m not nervous at all.'],
  },
  traitor: {
    hello: ['Which side am I on? Good question.', 'You came all this way. For me.'], won: ['You beat half of me.', 'I sent the other one last time.'], lost: ['They always come back.', 'One of yours let me in.'],
    pick: ['I already know which one you’ll pick.', 'One of them just nodded to me.', 'Choose. I’ll wait.'], took: ['He worked for me once.', 'I have others.'], big: ['Everybody can be replaced.', 'That one was tired anyway.'],
    lost1: ['He asked me to.', 'One of yours looked away.'], doubt: ['You spared my {p}. Now I know.', 'You could have taken my {p}. You didn’t. Thank you.'], eve: ['Look at them. One of them is smiling.', 'Count them again.'], dusk: ['This is my time.', 'Listen. Footsteps.'],
    betrayed: ['He was never yours.', 'Your {p} sends his regards.'], struck: ['Well done. I taught him that.', 'My {p}. I almost feel something.'], caughtme: ['You see them now. Good.', 'Clever. I’ll find another.'], wrongyou: ['That one loved you.', 'He would have died for you. He did.'], accuse: ['You. {p}. Step forward.'], caughtyou: ['I know my own kind.'], wrongme: ['I’m allowed one mistake.'],
    check: ['Check. Ask your pieces who told me.', 'Somebody left the door open.'], checked: ['Interesting.', 'You got that from me.'], prize: ['Your queen says goodbye. She knew.', 'She was never yours.'], even: ['Both of me are pleased.', 'We win together. Or lose. Same thing.'],
    peace: ['No more masks.'], loss: ['So that’s what it feels like.', 'Half of me is proud of you.'], win: ['Nobody saw anything.', 'You looked everywhere except behind you.'], idle: ['I have all night.', 'He’s still there. The one behind you.'],
  },
  other: {
    hello: ['Hi! I’m new. Are you new too?', 'You found me. Hi.'], won: ['You again. I kept your seat warm.', 'You left. I didn’t.'], lost: ['You came back. They always come back.', 'I knew you would sit down again.'],
    pick: ['Pick one of mine. They don’t mind. They don’t mind anything now.', 'I picked one of yours. It was already awake.', 'A new day. Is it?'], took: ['He’s fine. He’s right behind you.', 'You took him. He’s still here.', 'That’s okay. I have him twice.'], big: ['She says hello. From down here.', 'Now nobody is watching you. Except me.'],
    lost1: ['Can I keep it? I’ll put it with the others.', 'It’s still warm.', 'It didn’t make a sound.'], doubt: ['You left my {p} alone. It was hoping you would help.', 'My {p} was looking at you. Did you see?'], eve: ['It’s getting dark. It’s always getting dark.', 'Don’t turn the light on.'], dusk: ['I like the dark. You can’t see my other face.', 'Did you lock the door?'],
    betrayed: ['Your {p} remembers you.', 'It knew your name.'], struck: ['You moved my {p}. I felt that.', 'Do that again.'], caughtme: ['How did you see that? I covered the mirrors.', 'It wasn’t supposed to move.'], wrongyou: ['That one was your friend. Was.', 'It waved at you. You didn’t look.'], accuse: ['You blinked, {p}.'], caughtyou: ['It told me. It tells me everything.'], wrongme: ['Oops. I can make another.'],
    check: ['Check. Found you.', 'Your king isn’t hiding very well.'], checked: ['He isn’t in there any more.', 'You can’t scare a crown.'], prize: ['She can stay with me now.', 'I always wanted one of those faces.'], even: ['Good. Then neither of us has to leave.', 'Again. From the start. Like always.'],
    peace: ['So quiet now. Listen.'], loss: ['That’s okay. I’ll wait here.', 'You can go now. If the door opens.'], win: ['Stay. We can play again. And again. And again.', 'You’re one of us now. That’s nice.'], idle: ['I’m still here.', 'Don’t look behind you. It’s fine. Just don’t.', 'I can hear you thinking.'],
  },
};
// which face goes with it, for how long · how sure it is to be said (1: always) · p: it can cut something else short
const HOW = { hello: ['happy', 2600, 1, 3], won: ['think', 2600, 1, 3], lost: ['smug', 2600, 1, 3], pick: ['smug', 2000, .7, 2], took: ['angry', 1700, .5, 1], big: ['shock', 2300, 1, 2], lost1: ['happy', 1700, .5, 1], doubt: ['think', 2600, .9, 1], hint: ['smug', 2800, 1, 2], eve: ['smug', 2200, .75, 2], dusk: ['calm', 2000, .75, 1], betrayed: ['happy', 2800, 1, 3], struck: ['shock', 2600, 1, 3], caughtme: ['shock', 2600, 1, 3], wrongyou: ['happy', 2800, 1, 3], accuse: ['angry', 2600, 1, 3], caughtyou: ['smug', 2600, 1, 3], wrongme: ['worry', 2800, 1, 3], peace: ['calm', 2200, 1, 2], loss: ['sad', 0, 1, 4], win: ['happy', 0, 1, 4], idle: ['bored', 2600, 1, 0], check: ['smug', 1900, .5, 1], checked: ['shock', 1700, .5, 1], prize: ['happy', 2600, 1, 2], even: ['calm', 0, 1, 4] };
const FACE = { king: { hello: 'worry', dusk: 'worry', eve: 'worry', pick: 'worry', doubt: 'angry', win: 'worry' }, rook: { dusk: 'happy', eve: 'bored', doubt: 'angry' }, pawn: { dusk: 'worry', took: 'sad', caughtme: 'shock', wrongyou: 'sad', wrongme: 'sad', lost1: 'happy' }, queen: { hello: 'bored', took: 'bored', lost1: 'smug', betrayed: 'smug', win: 'smug', wrongme: 'bored' }, bishop: { wrongme: 'smug', loss: 'smug', took: 'smug' }, traitor: {}, other: {} };

// the one opposite you: a face, a name and what they say. first: your very first game · what: () → the kind of piece they picked, for those who can't keep quiet about it
// odd: how often it is the other one who talks (only the Pawn) · bare: it stares, and does not blink any more
const DEEP = { hz: 205, kind: 'triangle', gain: 1.1 };
export function Seat(who, { odd = 0, bare = false, first = false, quiet = false, name = '', what = () => 0, square = () => null } = {}) {
  const F = FOES[who], mask = bare ? 'other' : who, big = face(mask, { cls: 'big' }), small = face(mask, { cls: 'sm' }), words = h('p', { class: 'seat-w', 'aria-live': 'polite' }), card = h('div', { class: 'seat' }, big.el, h('div', { class: 'seat-b' }, words)), tip = h('div', { class: 'seat-tip', hidden: true, 'aria-hidden': 'true' }), faces = [big, small]; let strange = false, at = -1e9, rank = 0, was = [], timer = 0, idle = 0, dead = false, turn = ''; const told = {};
  const each = f => faces.forEach(f);
  function speak(text, key) {
    const [mood, ms, , p] = HOW[key] || ['calm', 2400, 1, 2], t = performance.now(); if (p < rank && t - at < 1500) return; at = t; rank = p; clearTimeout(timer); each(f => { f.feel((FACE[who] || {})[key] || mood, ms); f.speak(Math.min(1500, 260 + text.length * 26)); }); babble(Math.ceil(text.split(/\s+/).length * 1.5), strange ? DEEP : F.voice);
    words.textContent = text; tip.textContent = text; tip.hidden = false; tip.classList.remove('out'); if (!calm()) for (const e of [card.lastChild, tip]) e.animate([{ transform: 'scale(.92)', opacity: .2 }, { transform: 'scale(1.03)', opacity: 1, offset: .6 }, { transform: 'none', opacity: 1 }], { duration: 190, easing: 'ease-out' }); if (key !== 'loss' && key !== 'win') timer = setTimeout(() => { rank = 0; tip.classList.add('out'); }, 2600 + text.length * 34);
  }
  function hear(key, x = {}) {
    if (dead) return; const W0 = SAY[who]; strange = odd > 0 && Math.random() < odd; clearTimeout(idle); if (x.to) { const q = square(x.to); if (q) each(f => f.look(q[0], q[1])); }
    if (key === 'moved' || key === 'answered') { turn = key; if (key === 'answered') idle = setTimeout(() => hear('idle'), 24000); return; }
    if (key === 'took' && x.k >= 4) key = 'big'; if (key === 'lost') key = x.k >= 4 && W0.prize ? 'prize' : 'lost1'; let k = x.k; if (strange && !SAY.other[key]) strange = false; const W = strange ? SAY.other : SAY[who]; let L = W[key];
    if (key === 'eve') { const z = what(); if (z && W.hint) { k = z; if (who === 'bishop') { const O = (x.kinds || []).filter(q => q !== z); k = O.length ? O[Math.floor(Math.random() * O.length)] : 0; } if (k) { key = 'hint'; L = W.hint; } } if (first && k && !told.eve) { key = 'eve'; } }
    const F1 = first && FIRST[key], n1 = told[key] || 0; if (F1 && n1 < F1.length) { told[key] = n1 + 1; return out(F1[n1], key, k); } if (!L || !L.length) return; const always = HOW[key][2], gap = performance.now() - at; if (quiet && (always < 1 || key === 'idle')) return; if (always < 1 && (Math.random() > always || gap < 5200)) return;
    const free = L.filter(t => !was.includes(t)), pool = free.length ? free : L; let t = pool[Math.floor(Math.random() * pool.length)]; if (/\{p\}/.test(t) && !(k >= 0)) { const plain = pool.filter(q => !/\{p\}/.test(q)); if (!plain.length) return; t = plain[0]; } was = [t, ...was].slice(0, 8); return out(t, key, k);
  }
  function out(t, key, k) { t = t.replaceAll('{p}', NAME[k] || 'piece'); t = t[0].toUpperCase() + t.slice(1).replace(/([.!?] )([a-z])/g, (_, a, b) => a + b.toUpperCase()); speak(t, key); return t; }
  return { card, small: small.el, tip, words, name: name || F.name, hear, say: speak, glitch: ms => each(f => f.glitch(ms)), fall() { each(f => f.fall()); }, stand() { each(f => { f.stand(); f.feel('calm'); }); }, look: (x, y) => each(f => f.look(x, y)), end() { dead = true; clearTimeout(timer); clearTimeout(idle); each(f => f.end()); } };
}
