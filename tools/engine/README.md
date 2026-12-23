# Hype engine

The network behind the clones: Maia-3 5M (CSSLab, AGPL-3.0) trained further on real chess.com and Lichess games in
hyperbullet, bullet, blitz and rapid. It also sees both clocks and the rhythm of the last moves, and it predicts
the move, the think time, premoves and a style vector per move.

    g++ -O3 -march=native -shared -fPIC -o libhc.so hc.cpp    # reads games, makes the training positions
    python3 crawl.py                                          # chess.com games (public archives)
    python3 build.py                                          # packs games into data/*.npz
    python3 train.py 2.5 c [w/start.pt]                       # hours to train, weights to go on from; writes w/hype.pt
    python3 export.py w/hype.pt w/hype.onnx                   # int8 network + heads (.json)

Copy the result to `site/models/hype-N.onnx` and `.json`. Models are cached for good, so use a new N each time and
change the name in `site/js/brain/hype-worker.js` and `clone-build-worker.js`.

hype-1 is 25 minutes of training at 1.6e-4, blended: 45% of the result with 55% of the original Maia-3 weights. Trained
alone, that learning rate improved hyperbullet but unlearned the slower formats; the blend has a lower error than Maia-3
in all four. A next version could train on from it gently (train.py with w/start.pt).
