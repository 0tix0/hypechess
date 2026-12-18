title: Understanding accuracy and blunders in fast chess
description: What accuracy scores really measure, why bullet accuracy looks low, and how to read a game review so it shows you what actually lost the game.
order: 12

After a game, most sites show an accuracy score and a list of inaccuracies, mistakes and blunders. In bullet these numbers can look brutal. Knowing what they measure helps you use them well instead of feeling bad about them.

## How accuracy is calculated

Modern accuracy scores are based on **winning chances**, not raw engine numbers. An engine evaluation such as +1.5 is converted into a probability of winning, roughly how often a position like that is won. Each of your moves is scored by how much winning chance it gave away compared with the best move. Accuracy then averages those losses into a number from 0 to 100.

Using winning chances matters. Dropping from +8 to +6 barely changes your chances (you are still winning), while dropping from +1 to −1 changes them enormously. A good accuracy system treats the second as much more serious.

## Why bullet accuracy looks low

Accuracy in 1-minute games is usually much lower than in rapid games, even for strong players. That is expected:

- You have about a second per move, so you play the first reasonable move rather than the best.
- Scrambles at the end of games produce many large swings.
- Engine evaluations do not know about the clock. A move that saves three seconds in a won position may score as an inaccuracy even though it was the practical choice.

Compare your bullet accuracy only with your own bullet games, or with players at your rating in the same time control.

## Inaccuracy, mistake, blunder

Most reviews classify moves by how much winning chance they lost: a small loss is an inaccuracy, a larger one a mistake, and a large one, such as hanging a piece, a blunder. In bullet, focus on blunders first. Inaccuracies are normal at this speed; blunders decide games.

## Reading a bullet review well

A useful review answers three questions:

1. **Where did the game turn?** Find the first blunder. Often everything after it is noise.
2. **How much time did that move take?** An instant blunder points to a premove or panic problem. A slow blunder points to a calculation problem.
3. **How much time was left?** Blunders with under five seconds are a scramble problem (see [time scrambles](/learn/time-scrambles)); blunders with plenty of time are a pattern problem.

hypechess shows the clock next to every move in its review, so you can answer all three questions in seconds. Its training then collects your own blunders into drills, so the positions you got wrong come back until you get them right.

## Don't chase the number

A high accuracy score is pleasant, but bullet is won by practical decisions. A player with 70% accuracy who never flags in winning positions will beat a player with 80% accuracy who runs out of time. Use accuracy to find your worst moves, not as a goal in itself.
