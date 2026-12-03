# question-relay Specification

## Purpose
Let people answer the questions a triage or clarify run is waiting on by replying in the issue, so Alex and Sam never need Fabro's web UI, Slack or a terminal.

## Requirements

### Requirement: Waiting questions are posted to the issue

When a run the bridge started for an issue is waiting on a question, the bridge SHALL post it to the issue once, as a comment with the question, its choices lettered A, B, C… if it has any, and how to reply. If several are waiting, it SHALL post them one at a time, oldest first.

#### Scenario: Multiple-choice question

- **WHEN** the run for issue 42 waits on a question with the choices "Weekly list" and "Map view"
- **THEN** issue 42 gets one comment showing the question, "A. Weekly list" and "B. Map view", and saying to reply with a letter

#### Scenario: Question already posted

- **WHEN** the bridge sees the same waiting question again
- **THEN** it posts no second comment

### Requirement: Multiple-choice answers

For a multiple-choice question, a reply that is a choice's letter or its label, ignoring case and surrounding spaces and punctuation, SHALL be sent to Fabro as that choice. If the question allows free text, any other reply SHALL be sent as text.

#### Scenario: Choice by letter

- **WHEN** Alex replies "b" to the question with choices A and B
- **THEN** the bridge sends Fabro `{"kind":"selected","option_key":<B's key>}`

#### Scenario: Free text allowed

- **WHEN** Alex replies "both, as tabs" to a multiple-choice question that allows free text
- **THEN** the bridge sends Fabro `{"kind":"text","text":"both, as tabs"}`

### Requirement: Yes-or-no answers

For a yes-or-no or confirmation question, `yes` and `no` SHALL be sent as yes and no. A reply starting with `not quite:` SHALL be sent as text when the question allows free text, so the run gets the reason, and as no otherwise, with the reason kept in the issue.

#### Scenario: Not quite, with free text allowed

- **WHEN** Sam replies "not quite: the dates should be in local time" to a yes-or-no question that allows free text
- **THEN** the bridge sends Fabro `{"kind":"text","text":"not quite: the dates should be in local time"}`

#### Scenario: Not quite, without free text

- **WHEN** Sam replies "not quite: wrong venue" to a yes-or-no question that doesn't allow free text
- **THEN** the bridge sends Fabro `{"kind":"no"}`

### Requirement: Free-text answers

For a free-text question, the whole reply SHALL be sent as text.

#### Scenario: Free-text reply

- **WHEN** Alex replies "The Jazz Spot in Somerville" to a free-text question
- **THEN** the bridge sends Fabro `{"kind":"text","text":"The Jazz Spot in Somerville"}`

### Requirement: Replies that can't be sent are reported

A reply from an intake user that doesn't fit the question, an answer Fabro rejects, and a multi-select question, which this change doesn't relay, SHALL each get a plain comment on the issue, and the question SHALL stay waiting.

#### Scenario: Reply that doesn't fit

- **WHEN** Alex replies "maybe" to a multiple-choice question that doesn't allow free text
- **THEN** Fabro gets no answer, and the bridge comments that the reply should be one of the letters shown

#### Scenario: Multi-select question

- **WHEN** a run waits on a multi-select question
- **THEN** the bridge comments that Nate will answer this one in Fabro, and sends no answer

#### Scenario: Fabro rejects the answer

- **WHEN** Fabro answers that the question was already answered
- **THEN** the bridge comments that the question no longer needs an answer

### Requirement: Who may answer

A reply SHALL count as an answer only when its author is on the bridge's intake list. Other replies SHALL be ignored.

#### Scenario: Another intake user answers

- **WHEN** Sam, who is on the intake list, answers a question on an issue Alex opened
- **THEN** the reply is taken as the answer

#### Scenario: Someone not on the list replies

- **WHEN** a GitHub user who isn't on the intake list replies "A"
- **THEN** Fabro gets no answer and the question keeps waiting

### Requirement: The answer is recorded in the issue

After Fabro accepts an answer, the bridge SHALL comment which answer the run received, so the issue stays the record of what was decided.

#### Scenario: Answer confirmed

- **WHEN** Fabro accepts the answer "Map view"
- **THEN** the bridge comments that the run received "Map view"
