# Round 3 sweep summary

Fixture: ds-admin, WP 7.2-RC3, 128 admin screens in 6 chunks plus the editor chrome. One line per chunk, from tools/sweep.sh. Runs labeled r8 measured 1e1f208, r9 measured a434c59 (fc = forced colors with stored light, fcd = with stored dark).

- Editor chrome runs only in light, dark-OS and forced colors with stored light, since the editors keep core's light chrome; the r8 dark chrome line ("1 run problem": no pages ran) is that.
- r8-fcd-c0's 37 theme-owned failures led to a434c59 (sheet off under forced colors); r9 reruns forced colors with stored dark.
- r9-fcd-c1's login timeout was rerun as r9-forced-colors-dark-c1. Chunks c2 to c5 of r9 did not run: free disk on the shared volume fell under the 8 GiB stop line (to 0.5 GiB) from other processes.


- r8-dark-c0 theme commit `1e1f208`: unique failures 3 theme-owned, 0 with no owner, 188 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
- r8-dark-c1 theme commit `1e1f208`: unique failures 0 theme-owned, 38 with no owner, 519 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
- r8-dark-c2 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 236 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-dark-c3 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 254 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-dark-c4 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 304 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
- r8-dark-c5 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 215 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-dark-cchrome : unique failures 0 theme-owned, 0 with no owner, 0 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-dark-os-c0 theme commit `1e1f208`: unique failures 3 theme-owned, 0 with no owner, 188 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
- r8-dark-os-c1 theme commit `1e1f208`: unique failures 0 theme-owned, 38 with no owner, 520 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
- r8-dark-os-c2 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 241 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-dark-os-c3 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 254 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-dark-os-c4 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 305 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
- r8-dark-os-c5 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 215 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-dark-os-cchrome : unique failures 0 theme-owned, 0 with no owner, 0 new and 0 worse third-party, 2 reviewed third-party; 0 run problems
- r8-fc-c0 : unique failures 0 theme-owned, 0 with no owner, 202 new and 0 worse third-party, 17 reviewed third-party; 0 run problems
- r8-fc-c1 : unique failures 0 theme-owned, 7 with no owner, 351 new and 0 worse third-party, 6 reviewed third-party; 0 run problems
- r8-fc-c2 : unique failures 0 theme-owned, 0 with no owner, 203 new and 0 worse third-party, 13 reviewed third-party; 0 run problems
- r8-fc-c3 : unique failures 0 theme-owned, 0 with no owner, 125 new and 0 worse third-party, 19 reviewed third-party; 0 run problems
- r8-fc-c4 : unique failures 0 theme-owned, 1 with no owner, 111 new and 0 worse third-party, 116 reviewed third-party; 0 run problems
- r8-fc-c5 : unique failures 0 theme-owned, 0 with no owner, 139 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-fc-cchrome : unique failures 0 theme-owned, 0 with no owner, 0 new and 0 worse third-party, 1 reviewed third-party; 0 run problems
- r8-fcd-c0 : unique failures 37 theme-owned, 3 with no owner, 410 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
- r8-fcd-c1 : (no summary: STOP: 7 GiB free)
- r8-fcd-c2 : (no summary: STOP: 7 GiB free)
- r8-light-c0 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 201 new and 6 worse third-party, 15 reviewed third-party; 0 run problems
- r8-light-c1 theme commit `1e1f208`: unique failures 0 theme-owned, 38 with no owner, 520 new and 0 worse third-party, 3 reviewed third-party; 0 run problems
- r8-light-c2 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 286 new and 0 worse third-party, 5 reviewed third-party; 1 run problems
- r8-light-c3 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 305 new and 0 worse third-party, 20 reviewed third-party; 1 run problems
- r8-light-c4 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 144 new and 8 worse third-party, 153 reviewed third-party; 0 run problems
- r8-light-c5 theme commit `1e1f208`: unique failures 0 theme-owned, 0 with no owner, 215 new and 0 worse third-party, 0 reviewed third-party; 1 run problems
- r8-light-cchrome : unique failures 0 theme-owned, 0 with no owner, 0 new and 0 worse third-party, 2 reviewed third-party; 0 run problems
- r9-fcd-c0 : unique failures 0 theme-owned, 0 with no owner, 434 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
- r9-fcd-c1 : (no summary: TimeoutError: page.waitForNavigation: Timeout 60000ms exceeded.)
- r9-fcd-c2 : (no summary: STOP: 4 GiB free)
- r9-forced-colors-dark-c1 theme commit `a434c59`: unique failures 0 theme-owned, 14 with no owner, 543 new and 0 worse third-party, 0 reviewed third-party; 0 run problems
