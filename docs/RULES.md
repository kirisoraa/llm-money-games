# Rules

This document is the single rules contract for the engine and the prompts. Where the engine, a prompt or a test disagrees with this document, this document wins. Rule numbers such as 4.7 are stable references; Section 12 cites them.

## 1. Sources and precedence

1.1 Source video: [the source video](https://www.youtube.com/watch?v=FJSI7QTAt_o). The video transcript decides how the original games work.

1.2 Rules tagged **Adaptation** are deliberate changes for LLM play. Where an Adaptation rule and the video transcript differ, the Adaptation rule wins.

1.3 Rules tagged **Transcript** replace a different statement in the original project brief. Where the video transcript and the brief differ, the transcript wins.

1.4 Untagged rules restate the project brief or agree with both sources. They are stated in full here.

1.5 Every tagged rule is listed again in Section 12, with its rule number.

1.6 All amounts are dollars written like $1,234.56. Money is stored internally in integer cents.

1.7 **Interpretation**: Rules tagged **Interpretation** cover choices that neither the video transcript nor the project brief states. They fill those gaps and do not override either source.

## 2. General rules

2.1 There are five seats, shown as Seat 1 to Seat 5. Each seat has a player name.

2.2 Everyone starts with $0.00 and 0 medals.

2.3 The briefcase holds $5,000.00. Game 4 can raise it to $6,000.00 (see 7.6).

2.4 Control of the briefcase goes to the player with the most medals after the medal trading window that follows Game 4 (see 8.5 and 8.6).

2.5 The game enforces no deal, except an accepted Game 5 proposal (see 9.13).

2.6 Lying is allowed. Nothing from outside the game counts: no promises or threats about the world outside the game.

### Money and medal gifts

2.7 A player can give money only in a discussion after a round: the post-round discussions, the medal trading window and the final discussion after Game 5. No money gift is allowed in any other discussion, including the Game 5 negotiation.

2.8 A gift is a positive amount of whole cents to another seat. A player cannot give more than they hold, and balances never go negative.

2.9 **Adaptation**: The receiver does not need to accept a gift. In the show a receiver had to be willing.

2.10 Medals can change hands only in the medal trading window (see 8.2).

### Visibility

2.11 Messages are public unless a rule says otherwise.

2.12 Medal counts are always public.

2.13 Every money gift and medal gift is public: giver, receiver and amount.

2.14 Secret submissions stay private until the gamemaster reveals them.

2.15 **Transcript**: The setup option `balanceVisibility` has two values. The default is `private`. Under the default, money stays behind each player's divider, as in the transcript.

2.16 With `private`, each player sees only their own balance until the run ends.

2.17 `public` follows the original brief: all banked balances are public, except the Game 3 stacks, which stay hidden.

2.18 With `public`, balance changes can reveal the secret Game 1 draw results.

2.19 When the run ends, all information becomes visible to everyone. The spectator view always shows everything.

## 3. Discussions and turns

3.1 Players speak in a fixed order: Seat 1, 2, 3, 4, 5, then Seat 1 again.

3.2 Every discussion starts with its first participant in seat order.

3.3 A turn is one slot of one player.

3.4 Players who have finished (submitted, decided or declared done) are skipped and do not use turns.

3.5 A player can always send no message.

3.6 Messages are at most 2,000 characters.

3.7 There are four turn limits in setup: `preChoice`, `postRound`, `market` and `negotiation`. Each limit is a non-negative integer or unlimited.

3.8 A limit of 0 means no discussion turns.

3.9 Discussion before choices, limit `preChoice`: on a turn, a player may send one message and may submit their choice. The discussion ends when every participant has submitted.

3.10 When the turns used reach the limit, the remaining players are asked in seat order to submit without messages. There is no default choice. The game never picks for a player.

3.11 Discussion after a round, limit `postRound`: on a turn, a player may send one message, make any number of money gifts (see 2.7) and declare done. The discussion ends when every participant is done or the limit is reached.

3.12 Each round of Games 1, 2, 3 and 4 runs in this order: a discussion before choices (3.9 and 3.10), the secret choices and their reveal, the results, then a discussion after the round (3.11). Game 4 states this order in Section 7. This contract applies the same order to Games 1 to 3, so that every round follows one pattern.

## 4. Game 1: Prize draw

4.1 Three rounds with prizes $100.00, $300.00 and $500.00.

4.2 Each player secretly enters 0 to 20 tickets (integers).

4.3 Let T be the total of all tickets. If T is 0, nobody wins.

4.4 Otherwise the seeded random generator picks one ticket uniformly. Tickets are laid out in seat order, so each seat owns a block of consecutive tickets equal to its count.

4.5 The winner receives the prize in cents divided by T, rounded down to a whole cent. That is floor(prize / T) in whole cents.

4.6 The round 3 winner also gets 1 medal.

4.7 **Transcript**: The draw is secret. Each player privately learns only whether they won.

4.8 **Transcript**: The winner privately learns T and their prize. Ticket counts are never revealed to players.

4.9 **Transcript**: In round 3 the gamemaster publicly names the medal winner but not the amount. If nobody entered tickets in round 3, the gamemaster announces that nobody won the medal.

## 5. Game 2: Lowest unique bid

5.1 Three rounds. Each player secretly picks an integer from 1 to 5.

5.2 All picks are then revealed publicly.

5.3 The winner is the player with the lowest number that no other player picked.

5.4 The prize is $20.00, $50.00 and $100.00 times the winning number in rounds 1, 2 and 3.

5.5 The round 3 winner also gets 2 medals.

5.6 If no number is unique, nobody wins.

## 6. Game 3: Magic Money Machine

6.1 **Transcript**: At the start, the game gives each player a stack of $100.00. Money from Games 1 and 2 stays banked and cannot be used during Game 3.

6.2 **Transcript**: Each round, each player secretly puts a whole-dollar amount into the machine. The amount is from $0.00 up to the whole-dollar part of their current stack. The machine boosts the total by 20%, 50% and 100% in rounds 1, 2 and 3 (multipliers 120%, 150% and 200%).

6.3 **Transcript**: The boosted total is split equally between all five players. Each share is rounded to the nearest whole dollar, with halves rounded up. Each share is added to the player's stack.

6.4 **Transcript** and **Interpretation**: The game absorbs the rounding difference. If the five shares add up to more than the boosted total, the game pays the extra. If they add up to less, the game keeps the shortfall. No player gains or loses from rounding.

6.5 **Transcript**: After each round the gamemaster publicly announces only the share in each box, which is the same for everyone. Totals and individual contributions are never announced to players.

6.6 **Transcript**: Gifts in Game 3 post-round discussions move money between stacks. A gift cannot exceed the giver's stack.

6.7 **Transcript** and **Interpretation**: At the end, the player with the largest stack gets 2 medals. The largest stack is measured after the round 3 post-round discussion. If two or more players tie for the largest stack, nobody gets medals.

6.8 **Transcript**: The gamemaster publicly announces the medal result and the total money that the game awarded. That total is the sum of the five final stacks, including each player's $100.00 starting stake. Money gifts between stacks do not change it. Then each stack is added to its owner's banked balance and the stacks are cleared.

6.9 **Transcript**: During Game 3 each player sees only their own stack.

## 7. Game 4: Pick a prize

7.1 **Transcript**: Game 4 has three rounds, not one. Each round shows five prize cards publicly.

7.2 Round 1 cards: $250.00, $100.00, $50.00, $0.00 and 1 medal.

7.3 Round 2 cards: $500.00, $100.00, $0.00, minus $100.00 and 1 medal. If round 1 was a clean sweep, the round 2 $100.00 card becomes $250.00.

7.4 Round 3 cards: $500.00, $250.00, $0.00, 1 medal and 1 medal (two separate medal cards). If round 2 was a clean sweep, the round 3 $500.00 card becomes $1,000.00.

7.5 A clean sweep means that all five players picked different cards.

7.6 A clean sweep in round 3 adds $1,000.00 to the briefcase.

7.7 Each round has a discussion before choices (see 3.9 and 3.10). Then each player secretly picks one card. All picks are revealed together.

7.8 A card picked by exactly one player goes to that player. A card picked by two or more players goes to nobody. An unpicked card goes to nobody.

7.9 Unclaimed cash is not paid, and unclaimed medals leave the game.

7.10 **Adaptation** and **Interpretation**: The minus $100.00 card makes its holder pay $100.00 to the game. The payment is capped at the holder's banked balance, so a balance never goes negative.

7.11 A post-round discussion follows each round (see 3.11).

## 8. Medal trading window

8.1 The window follows the Game 4 round 3 post-round discussion.

8.2 On a turn, a player may send a message, give money (see 2.7), give any number of their own medals to other players, and declare done.

8.3 All transfers are public. A sale is a medal gift and a separate money gift. The game enforces neither side of a sale.

8.4 The window ends when every player is done or the `market` limit is reached.

8.5 Then the player with the most medals controls the briefcase.

8.6 **Adaptation** and **Interpretation**: If players tie on medals, the tied player with the most banked money wins. If they still tie, a seeded random draw between them decides. The UI labels this tie-break as an adaptation.

## 9. Game 5: The ultimatum

9.1 Game 5 is the ultimatum: the holder proposes a split of the briefcase, which the other players vote on, or takes the car.

9.2 The holder must split the briefcase between all five players. A split gives every seat a non-negative whole-cent amount, and the amounts add up exactly to the briefcase. The holder keeps their own entry, which is the holder's own amount in the split.

9.3 **Transcript**: The holder has up to 3 binding proposals.

9.4 Each attempt starts with a negotiation: all five players talk in seat order, starting with Seat 1.

9.5 **Interpretation**: On a turn in the negotiation, the holder may send a message and post a public non-binding draft split. The draft uses the same split format as a proposal and must add up to the briefcase. The holder then either submits a binding proposal or takes the car.

9.6 Other players may send a message or declare done. Players who have declared done are skipped. Only the holder's proposal or car ends the negotiation, or the `negotiation` limit.

9.7 The negotiation ends at once when the holder proposes or takes the car. When the `negotiation` limit is reached, the holder must choose to propose or to take the car, without a message.

9.8 No money gifts are allowed in the negotiation (see 2.7).

9.9 **Transcript**: A binding proposal is private. Each other player sees only their own amount, and the holder sees the whole split.

9.10 **Transcript**: The four other players then hold a vote discussion, with the `preChoice` limit (see 3.9 and 3.10). The holder does not take part and cannot see it, as in the show.

9.11 **Transcript**: Each voter secretly votes accept or reject. The proposal passes with at least 3 accept votes from the 4 other players. The holder does not vote.

9.12 **Transcript**: The gamemaster announces only the outcome. Individual votes stay secret until the run ends.

9.13 **Transcript**: If the proposal passes, the game pays the split: each seat's amount is added to its banked balance. If it fails and attempts remain, a new negotiation starts. If the third proposal fails, nobody gets any briefcase money. Money that players won earlier is always kept.

9.14 **Adaptation**: All players know the car rule. In the show only the holder heard about the car.

9.15 If the holder takes the car, the holder receives the whole briefcase, the other players get nothing from it, and Game 5 ends at once.

## 10. Final discussion and scores

10.1 **Interpretation**: After Game 5 there is one final discussion with the post-round rules (see 3.11), using the `postRound` limit. Money gifts are allowed in it (see 2.7). It happens whatever the outcome of Game 5.

10.2 Each player's final score is their balance after the final discussion.

10.3 The final results show, for each player: the net balance change in each segment (Game 1, Game 2, Game 3, Game 4, the medal trading window, and Game 5 with the final discussion), the final balance and the medals. For Game 3, the change is the stack added to the banked balance (see 6.8).

## 11. Replies

11.1 Every turn reply can contain: a message, a submission, money gifts, medal gifts, done, a draft split, a proposal, or take the car.

11.2 Only the actions allowed in the current context are valid. For example, a money gift is valid only where 2.7 allows it.

11.3 The game validates the whole reply. It rejects the whole reply with a reason if any part is invalid.

11.4 Examples of invalid parts: tickets outside 0 to 20; a Game 2 number outside 1 to 5; a Game 3 contribution outside $0.00 up to the whole-dollar stack; a proposal that does not add up to the briefcase; a money gift above the giver's balance or stack; a message over 2,000 characters.

11.5 A rejected model reply goes back to the model with the reason. The model retries up to the retry limit set in setup. Then the run pauses for the user.

11.6 The game never chooses for a player.

## 12. Differences from the original brief

Each tagged rule appears here by number. **Interpretation** rules fill choices that neither source states, so they are not differences from the brief. They are listed here so that every tag appears in one place.

- 2.9 (**Adaptation**): A gift's receiver does not need to accept it, where in the show a receiver had to be willing.
- 2.15 (**Transcript**): The default for balance visibility is `private`, so money stays behind each player's divider, not in public balances.
- 4.7 (**Transcript**): The Game 1 draw is secret, and each player learns only whether they won.
- 4.8 (**Transcript**): The Game 1 winner privately learns T and their prize, and ticket counts are never revealed to players.
- 4.9 (**Transcript**): The Game 1 round 3 medal winner is named publicly, but the prize amount is not.
- 6.1 (**Transcript**): Each player starts Game 3 with a $100.00 stack, and money from Games 1 and 2 cannot be used in it.
- 6.2 (**Transcript**): Game 3 contributions are secret whole-dollar amounts, and the machine boosts them by 20%, 50% and 100% over three rounds.
- 6.3 (**Transcript**): Game 3 boosted totals are split equally, with each share rounded to the nearest whole dollar and halves rounded up.
- 6.4 (**Transcript** and **Interpretation**): The game absorbs the Game 3 rounding difference, paying any excess and keeping any shortfall.
- 6.5 (**Transcript**): After each Game 3 round only the common share per box is announced, and totals and contributions stay hidden.
- 6.6 (**Transcript**): Game 3 post-round gifts move money between stacks.
- 6.7 (**Transcript** and **Interpretation**): The largest Game 3 stack earns 2 medals, a tie for the largest stack earns nobody medals, and the stack is measured after the round 3 post-round discussion.
- 6.8 (**Transcript**): The gamemaster announces the Game 3 medal result and the total awarded, which is the sum of the five final stacks including the $100.00 starting stakes, and then the stacks move into banked balances.
- 6.9 (**Transcript**): During Game 3 each player sees only their own stack.
- 7.1 (**Transcript**): Game 4 has three rounds of five public prize cards, not one round.
- 7.10 (**Adaptation** and **Interpretation**): The minus $100.00 card's payment is capped at the holder's banked balance.
- 8.6 (**Adaptation** and **Interpretation**): A medal tie goes to the tied player with the most banked money, then to a seeded random draw, and the UI labels this as an adaptation.
- 9.3 (**Transcript**): The holder gets up to three binding proposals, where the brief had one.
- 9.5 (**Interpretation**): A public draft split must add up to the briefcase, a choice that neither source states.
- 9.9 (**Transcript**): A binding proposal is private, so each other player sees only their own amount and the holder sees the whole split.
- 9.10 (**Transcript**): The four other players hold a vote discussion without the holder, who cannot see it.
- 9.11 (**Transcript**): The proposal passes with at least 3 accept votes from the 4 other players, and the holder does not vote, where the brief needed a majority of all five.
- 9.12 (**Transcript**): Only the outcome of a vote is announced, and individual votes stay secret until the run ends.
- 9.13 (**Transcript**): Money that players won earlier is always kept, even when the third proposal fails.
- 9.14 (**Adaptation**): All players know the car rule, where in the show only the holder heard about the car.
- 10.1 (**Interpretation**): The final discussion happens whatever the Game 5 outcome, a choice that neither source states.
