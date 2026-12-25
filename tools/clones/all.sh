# two at a time; every player of the site's list. OUT=<folder>/ bash all.sh
cd "$(dirname "$0")"; run() { while IFS='|' read -r u n t; do node --import ./hook.mjs build.mjs "$u" "$n" "$t" bullet,blitz 2>&1 | grep -v -i "warn\|trace"; done; }
(OUT="${OUT}a/" run <<'L'
hikaru|Hikaru Nakamura|GM
firouzja2003|Alireza Firouzja|GM
ghandeevam2003|Arjun Erigaisi|GM
wonderfultime|Minh Le|GM
oleksandr_bortnyk|Oleksandr Bortnyk|GM
gothamchess|Levy Rozman|IM
L
) &
(OUT="${OUT}b/" run <<'L'
magnuscarlsen|Magnus Carlsen|GM
nihalsarin|Nihal Sarin|GM
penguingm1|Andrew Tang|GM
jospem|José Martínez|GM
imrosen|Eric Rosen|IM
annacramling|Anna Cramling|WFM
L
) & wait; echo ALL DONE
