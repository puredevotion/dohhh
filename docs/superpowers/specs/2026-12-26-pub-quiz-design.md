# Pub quiz and creator mode: design

Status: **built.** Approved on 2026-12-26.

## Goal

One player is quiz master: picks questions, reads them out, and decides when to
move on. No timers. Anyone can write question sets, keep them on their phone,
share them, and use them in a pub quiz. The current game and solo mode do not
change.

## Decisions

| Topic | Decision |
|---|---|
| Answering | Every team answers every question on a phone; the app scores |
| Question type | Four options, one correct. Explanation optional |
| Points | The existing four levels: +1/-1, +2/-1, +5/-3, +15/-10 |
| Sets | Every phone gets the full set |
| Quiz master | Never on a team; returns to their team when the role moves on |
| End | The quiz master finishes the quiz; categories act as rounds |

## A quiz evening

1. **Host.** "Host a game" gets a choice: Dohhh or Pub quiz. The host starts as
   quiz master. Lobby, teams, QR and four-word code are the existing ones.
2. **Pick.** The quiz master picks a set (built-in or custom), a category and a
   question. Questions already asked are marked.
3. **Ask.** Everyone sees the category and level, then the question and its four
   options when the quiz master opens it.
4. **Answer.** Anyone on a team can tap. The last tap counts, until answers are
   closed. The quiz master sees which teams have answered, not what.
5. **Close.** Answers are frozen.
6. **Reveal.** Correct answer, explanation if there is one, every team's answer
   and points.
7. **Next**, another category (standings are shown in between), or **Finish**.

No answer counts as wrong. A team whose only member is now quiz master is
empty: it keeps its score and neither gains nor loses points. "Never go below zero" is offered;
target score, streak cap and "Finish the round" are not.

**Tie for first:** Finish offers a deciding question that only the tied teams
answer, repeated until someone leads. From then on no other team can win. The quiz master may also accept a shared win.

**Latecomers** can join a team or start a new one on 0 points, between questions.
The current game does not allow this after the start (`allowLateJoin` is off).

## Quiz master role

- Changes only when no question is open. A takeover, or the host stepping in, drops
  the open question without points.
- The current quiz master or the host can appoint anyone. A "give back" button
  offers the previous quiz master.
- The new quiz master leaves their team; the old one returns to the team they
  left. A host who never had a team picks one.
- If the quiz master's phone is gone, any player can take over. The button only
  appears after 30 s without contact. That wait lives in the UI: the shared log
  has no trustworthy clock, so a modified app could skip it. Everyone sees who
  took over.
- A handover lists the questions the old quiz master opened but did not ask. The
  app warns before one of those is asked. A takeover cannot carry this list.

## Creator

- **My sets:** create, rename, duplicate, delete, share, export, import.
- **A set:** name, categories, questions. A new set starts with one category, so
  categories can be ignored.
- **A question:** text, four different options, the correct one, a level,
  optional explanation. Unfinished questions are kept as drafts and cannot be asked.
- **Limits:** 500 questions per set, 500 characters per question, 200 per option,
  1000 per explanation. The built-in bank averages about 560 bytes per question,
  so 100 questions is roughly 60 KB.

## Keeping and sharing sets

- **Stored in IndexedDB**, with a request for permanent storage on the first
  save. My sets shows whether the browser granted it. Deleting browser data, or
  losing the phone, still deletes sets.
- **Export to a file**, through the phone's share menu where there is one. This is
  the only real backup, and also an easy way to send a set by chat.
- **Phone to phone:** Share opens a temporary room with a QR code and four words,
  like a game. The receiver saves their own copy.
- **During a quiz** phones fetch the set automatically, for that quiz only. A
  "Save this set" button appears once the quiz is finished.
- Receiving a different version of a set you already have asks: replace or keep both.

## How it fits the code

**Engine**
- `game/created` gets `mode: 'dohhh' | 'quiz'`. `GameState` gets
  `quiz: QuizState | null`. Quiz rules live in a new `quiz.ts`, so the turn, bet
  and streak code is not touched. `scores`, teams, kick and lock are reused.
- New events, all from the quiz master unless noted:

  | Event | Carries |
  |---|---|
  | `quiz/set` | set hash, name |
  | `quiz/asked` | question number, question id, level, category, nonce, whether it decides a tie |
  | `quiz/opened` | question number |
  | `quiz/answered` (team member) | question number, option |
  | `quiz/closed` | question number, each team's final answer |
  | `quiz/revealed` | question number, correct option |
  | `quiz/master` (also host, or takeover) | player, questions already seen |
  | `quiz/finished` | none |

- **Scoring uses only these events, never the set itself.** A phone that is still
  downloading the set has the right scores and cannot fall out of sync.
- **`quiz/closed` lists the answers**, so an answer that arrives late, or is
  backdated after the reveal, cannot change the score.
- The quiz master's phone is therefore trusted for the correct answer. They wrote
  or chose the set, so this adds no new power.
- Custom sets get their own hash over all content. `packHash` ignores
  explanations and category names, which matter here.

**Net**
- Phones report who is on them, which sets they hold and who they are connected to.
  That tells the app who is still downloading and whether the quiz master is gone.
- Two new messages: ask for a set by hash, and send it in parts of at most 48 KB
  (the existing limit). Any phone that has the set can send it.
- Received sets and imported files go through one validator: hash, types, limits.
  Anything else is dropped.
- The game's `packHash` stays the built-in pack, so the version check at the door
  does not change, and a new quiz master can bring their own set mid-quiz.

**App**
- New screens: quiz master, quiz player, My sets, set editor. `Play.tsx` (946
  lines) is left alone. Results and the scoreboard are reused.
- All text in English and Dutch. Custom sets are shown as written.

**Version:** the protocol goes to 5, so everyone updates once.

## Known limits

- Every phone holds the set, so a technical player could read the answers.
- A phone without the set cannot show the question yet. The quiz master sees who
  is still downloading and can wait or read it aloud.

## Build order

Each step works and is tested on its own.

1. **Pub quiz with built-in questions:** engine rules, quiz master and player
   screens, role changes, finish and tie.
2. **Creator:** storage, editor, export and import.
3. **Custom sets in a quiz:** set transfer, picking a set, saving it afterwards.
4. **Phone-to-phone sharing** outside a quiz.

## Tests

- **Engine:** scoring per level, no answer, late and backdated answers, role
  changes and return to team, empty team, takeover, tie, non-quiz-master events
  refused, same result in any arrival order.
- **Net:** transfer in parts, a missing part, wrong hash, oversized set, sender
  leaving halfway.
- **App:** a two-browser quiz from lobby to results; make, export, delete and
  import a set.

## Not included

Typed answers, pictures, music, timers, cloud backup, a public library of sets,
editing one set together. The set format has a version number, so typed answers
and media can be added later.
