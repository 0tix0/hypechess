title: How Hypechess bots and clones work
description: Why Hypechess bots don't just play engine moves: human-move neural networks, personal playing profiles, and training bots that aim at your weaknesses.
order: 11

Most chess sites build bots by taking a strong engine and making it weaker on purpose. The result rarely feels human: it plays perfect moves, then randomly drops a piece. Hypechess takes a different approach, built for bullet players who want realistic practice.

## A model of how people actually play

At the core is Maia-3, a neural network from the University of Toronto that was trained on millions of human games to predict the move a player of a given rating would make in a position. Instead of asking "what is the best move?", it asks "what would a 1500-rated player most likely play here?". That makes its mistakes human mistakes: missed tactics, natural-looking but inaccurate moves, and the habits players at each level really have.

The model runs entirely in your browser, on your own device, in a background thread so the board stays smooth.

## Clones: playing like one specific person

A clone is a bot built from one player's real games. Hypechess reads their public games and builds a profile of how they play:

- **Their openings**, position by position: what they actually played and how often.
- **Their level**, by finding the rating at which the human model best predicts their moves.
- **Their style**: whether they capture, check, trade, retreat or bring the queen out early more or less than a typical player at their level.
- **Their mistakes by clock**: how often they go wrong with plenty of time, and how much more often when their clock runs low.
- **Their speed**: how long they really take per move in the opening, the middlegame and scrambles, including how often they premove.

The clone then plays in that style and waits as long as that person would. The profile is tested on the player's most recent games, which it never saw while learning, and the result is shown on the clone page.

## Training bots that aim at your weaknesses

The regular Hypechess bots are built for improvement rather than realism. They use an engine to list moves that are objectively sound, then choose among them the move most likely to make **you** go wrong, based on a model of your play:

- In the opening, they steer toward positions where your own results are poor.
- In the middlegame, they prefer moves where your likely replies include a mistake, especially the kinds of mistakes you make more than other players.
- As your clock drops, they play for more tricks, because that is when most players crack.

A higher-rated bot is allowed to give up less objective advantage to set a trap, so stronger bots are both sounder and harder to trick. After each game the bot tells you what it did, for example that it steered you into an opening where you score badly.

## What this means for practice

Playing an engine that never makes human mistakes teaches you very little about beating humans. Playing a bot that plays like your next opponent, or that targets the exact mistakes you keep making, turns every game into focused training. Combine it with [a weekly training plan](/learn/improve-at-bullet) and the review tools, and your bot games become the fastest way to fix your bullet chess.
