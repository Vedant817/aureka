# AUreka v8 — Cycle 40 cue checks

SHA-256 `2b18868a0dfe9243a0873a3922654060e66d1371931121c50c8b4bd3b01cb56f`

Recreate the 1920 × 1080 samples with `verify-film.py`. Each group in build8 contains the first, middle and last included frame of the SRT interval. The review checks the visible claim and clear space around the evidence.

| Cue | Interval | Frame files | Narration | Result |
|---|---|---|---|---|
| 1 | 00:00:00,033 --> 00:00:04,100 | view001–003.jpg | What if you change your mind just before your bank blocks your card? | Pass |
| 2 | 00:00:04,167 --> 00:00:10,300 | view004–006.jpg | You say, wait. Only block it temporarily. What happens to the first request? | Pass |
| 3 | 00:00:10,367 --> 00:00:14,533 | view007–009.jpg | In AUreka, that correction cancels the original authorization. | Pass |
| 4 | 00:00:14,600 --> 00:00:18,533 | view010–012.jpg | Watch it happen in the prototype, using a simulated bank. | Pass |
| 5 | 00:00:18,600 --> 00:00:24,167 | view013–015.jpg | First, a caller asks in Hindi about fixed deposit rates for senior citizens. | Pass |
| 6 | 00:00:24,233 --> 00:00:28,700 | view016–018.jpg | There's a detail missing. How long does she want to invest? | Pass |
| 7 | 00:00:28,767 --> 00:00:33,000 | view019–021.jpg | The agent asks for the term. She says two years. | Pass |
| 8 | 00:00:33,067 --> 00:00:37,767 | view022–024.jpg | Now the agent can pick the right row. Seven point five percent. | Pass |
| 9 | 00:00:37,833 --> 00:00:42,300 | view025–027.jpg | The document date and deposit conditions are right beside the answer. | Pass |
| 10 | 00:00:42,367 --> 00:00:47,000 | view028–030.jpg | Now she asks about her own deposit. When does it mature? | Pass |
| 11 | 00:00:47,067 --> 00:00:51,833 | view031–033.jpg | She uses the secure keypad. The code stays out of the conversation. | Pass |
| 12 | 00:00:51,900 --> 00:00:56,033 | view034–036.jpg | Only after verification does the agent read the maturity date. | Pass |
| 13 | 00:00:56,100 --> 00:01:01,667 | view037–039.jpg | She asks, how much will I get? She doesn't have to name the deposit again. | Pass |
| 14 | 00:01:01,733 --> 00:01:06,300 | view040–042.jpg | The first reply already warned that tax can change the final payout. | Pass |
| 15 | 00:01:06,367 --> 00:01:10,833 | view043–045.jpg | Now back to the card. The caller says someone else used it. | Pass |
| 16 | 00:01:10,900 --> 00:01:15,400 | view046–048.jpg | The agent proposes a permanent block and asks for verification. | Pass |
| 17 | 00:01:15,467 --> 00:01:21,300 | view049–051.jpg | Then he changes his mind. No, no. Just block it temporarily. | Pass |
| 18 | 00:01:21,367 --> 00:01:26,600 | view052–054.jpg | Watch the request change. The previous code can no longer approve anything. | Pass |
| 19 | 00:01:26,667 --> 00:01:30,500 | view055–057.jpg | The keypad is waiting for a fresh code for the temporary block. | Pass |
| 20 | 00:01:30,567 --> 00:01:36,067 | view058–060.jpg | The bank commits the change. The gateway checks the result before reporting success. | Pass |
| 21 | 00:01:36,133 --> 00:01:42,033 | view061–063.jpg | Here's the card record. The block is temporary, exactly as the caller requested. | Pass |
| 22 | 00:01:42,100 --> 00:01:47,333 | view064–066.jpg | He hangs up. When he calls back, the agent verifies him again. | Pass |
| 23 | 00:01:47,400 --> 00:01:52,133 | view067–069.jpg | The case history returns, but his previous authorization doesn't carry over. | Pass |
| 24 | 00:01:52,200 --> 00:01:56,367 | view070–072.jpg | He can now hear his balance without repeating the entire story. | Pass |
| 25 | 00:01:56,433 --> 00:02:01,700 | view073–075.jpg | For the last call, a borrower wants his loan balance and remaining instalments. | Pass |
| 26 | 00:02:01,767 --> 00:02:06,633 | view076–078.jpg | Again, the private details stay locked until he verifies on the keypad. | Pass |
| 27 | 00:02:06,700 --> 00:02:11,833 | view079–081.jpg | The bank shows forty thousand rupees outstanding and eighteen instalments left. | Pass |
| 28 | 00:02:11,900 --> 00:02:15,633 | view082–084.jpg | Then he asks, what would it cost to close the loan early? | Pass |
| 29 | 00:02:15,700 --> 00:02:21,567 | view085–087.jpg | The approved data doesn't give that fee. The agent hands the question to the loans team. | Pass |
| 30 | 00:02:21,633 --> 00:02:26,667 | view088–090.jpg | The loans team gets a masked loan reference and the remaining instalment count. | Pass |
| 31 | 00:02:26,733 --> 00:02:31,733 | view091–093.jpg | This is a simulated handoff. The fee question is still unresolved. | Pass |
| 32 | 00:02:31,800 --> 00:02:37,900 | view094–096.jpg | Behind each call, the model proposes an action. The gateway decides what's allowed. | Pass |
| 33 | 00:02:37,967 --> 00:02:42,600 | view097–099.jpg | Each verified decision carries an audit sequence number and a hash. | Pass |
| 34 | 00:02:42,667 --> 00:02:46,200 | view100–102.jpg | We ran two hundred simulated calls to check reliability. | Pass |
| 35 | 00:02:46,267 --> 00:02:50,667 | view103–105.jpg | In a separate speech test, all one hundred synthetic trials completed. | Pass |
| 36 | 00:02:50,733 --> 00:02:57,900 | view106–108.jpg | Completion measures whether the pipeline finished. The average token F one score was zero point eight. | Pass |
| 37 | 00:02:57,967 --> 00:03:04,067 | view109–111.jpg | The most important test is the one we started with. Did the bank do what the caller meant? | Pass |
| 38 | 00:03:04,133 --> 00:03:08,533 | view112–114.jpg | He changed his mind. Only the temporary block went through. | Pass |
