% The logic engine's program. A line's proof is one query, and each effect it reaches is one more. prove/3 starts a
% Prolog engine, named by the line, that evaluates the line's term. Where the proof reaches an effect (a built-in call, a
% record's opening or closing, a quantifier's members, a waypoint, or a wait), effect/4 yields the request and the query returns it. The pipeline performs the effect, and resume/3 posts its outcome to the line's
% engine, which continues from the effect. The engine holds its own stacks between queries, so a query never holds the runtime
% across an await, the proofs of several callers interleave at each effect, and a query evaluates only the part of the
% proof after the effect it resumes, however many effects its line performed.
%
% A verdict is proved, refuted, unknown or contradiction, and a call's outcome is the verdict its result states. Negation is
% negation as failure scoped to the outcomes of its line: a query reads only the outcome of the effect its own line
% performed. The engine doesn't hold facts: a quantifier reads its closed set of members through an effect, and TypeScript
% proves a waypoint over the reasoner. The records of the steps hold a proof.
:- module(haibun, [prove/3, resume/3, forget/1]).
:- use_module(library(lists)).
:- use_module(library(apply)).

% The depth of nested readings is bounded. until is bounded by its deadline.
max_depth(1000).

% prove(+Top, +TermText, -Outcome): Outcome is _{verdict} where the line's proof ended, or the effect it needs.
prove(Top, TermText, Outcome) :-
    term_string(Term, TermText),
    engine_create(Done, top(Term, Done), _, [alias(Top)]),
    engine_next(Top, Answer),
    outcome(Answer, Outcome).

top(Term, done(V)) :- ev(Term, [], [], [], 0, V).

% resume(+Top, +OutcomeText, -Outcome): continues the line's proof with the outcome of the effect it needed.
resume(Top, OutcomeText, Outcome) :- term_string(O, OutcomeText), engine_post(Top, O, Answer), outcome(Answer, Outcome).

outcome(done(V), _{verdict: V}) :- !.
outcome(need(K, P, R), _{need: K, path: P, request: RJ}) :- request_json(R, RJ).

% forget(+Top): removes the line's engine once its proof ended.
forget(Top) :- ( is_engine(Top) -> engine_destroy(Top) ; true ).

effect(K, P, R, O) :- engine_yield(need(K, P, R)), engine_fetch(O).

% child(+Parent, -Child): the next position under a node, Path-Counter, so a reading that proves its statements again takes
% new positions. The counter is a term in the node's frame.
child(P-Counter, C) :- arg(1, Counter, N0), N is N0 + 1, nb_setarg(1, Counter, N), append(P, [N], C).

naf(proved, refuted).
naf(refuted, proved).
naf(unknown, unknown).
naf(contradiction, contradiction).

% worse(+Held, +HeldWhy, +Found, +FoundWhy, -Kept, -KeptWhy): the verdict of a disjunction or a search without a proof, and the
% part that determined it. A contradiction is kept ahead of unknown, and unknown ahead of refuted, whatever their order; of two
% parts with one verdict, the later is kept.
alternative_rank(refuted, 1).
alternative_rank(unknown, 2).
alternative_rank(contradiction, 3).
worse(H, HW, F, FW, K, KW) :- alternative_rank(H, RH), alternative_rank(F, RF), ( RF >= RH -> K = F, KW = FW ; K = H, KW = HW ).

% reads(+Term): a term that only reads, which a conjunction still proves after a statement that is unknown: a call of a step that
% declares itself a read, or a reading over such statements. until waits between its proofs, so it isn't one.
reads(read(_)) :- !.
reads(Xs) :- is_list(Xs), !, maplist(reads, Xs).
reads(Term) :- Term =.. [F, _, X | Xs], F \== until, reads([X|Xs]).

% ev(+Term, +Path, +Bindings, +Ancestors, +Depth, -Verdict): the verdict of a term at a position.
% all(Xs): the statements a step states, proved in order under the step's own record, which is open while its action runs.
ev(all(Xs), P, B, A, D, V) :- !, conj(Xs, P-c(0), B, A, D, V, _).
ev(read(N), P, B, A, D, V) :- !, ev(call(N), P, B, A, D, V).
ev(call(N), P, B, _, _, V) :- !, effect(call, P, call(N, B), V).
ev(apply(M), P, B, A, _, V) :- !, apply_mode(A, Mode), waypoint(Mode, M, P, B, V).
ev(Term, P, B, A, D, V) :-
    Term =.. [F, N | Args],
    effect(open, P, open(N, B), Opened),
    (   Opened == refused -> V = unknown
    ;   D1 is D + 1, max_depth(Max),
        ( D1 > Max -> V = unknown, Why = depth(Max) ; reading(F, N, Args, P-c(0), B, A, D1, V, Why) ),
        close(P, N, V, Why)
    ).

% apply_mode(+Ancestors, -Mode): how a waypoint a line applies is proved. In a waypoint's proof it is a goal of the reasoner
% (prove). Under a negation its proof alone is read (check), so a negation never runs a wayfare. Elsewhere its proof is read, and
% its wayfare runs where the proof doesn't hold (run).
apply_mode(A, prove) :- memberchk(proving, A), !.
apply_mode(A, check) :- memberchk(negated, A), !.
apply_mode(_, run).

% close(+Path, +Node, +Verdict, +Why): closes a node's record with its verdict and, where it isn't proved, the path of the
% part that determined it or the reason the engine states.
close(P, N, V, Why0) :- ( V == proved -> Why = none ; Why = Why0 ), effect(close, P, close(N, V, Why), _).

% conj(+Statements, +Parent, +Bindings, +Ancestors, +Depth, -Verdict, -Why): Why is the position of the
% statement that determined a verdict other than proved. A reading reads its node as Parent, Path-Counter.
conj([], _, _, _, _, proved, none).
conj([X|Xs], P, B, A, D, V, Why) :-
    child(P, C), ev(X, C, B, A, D, V0),
    (   V0 == proved -> conj(Xs, P, B, A, D, V, Why)
    ;   V0 == unknown -> past_unknown(Xs, P, B, A, D, C, V, Why)
    ;   V = V0, Why = C
    ).

% past_unknown(..., +Unknown, -Verdict, -Why): the statements after one that is unknown, at position Unknown. Each that only
% reads is still proved, and the first that is refuted or a contradiction determines the verdict, since the conjunction doesn't
% hold whatever the unknown statement's verdict. The first statement that isn't a read ends the proof, so no action runs after
% an unknown, and the verdict stays unknown.
past_unknown([X|Xs], P, B, A, D, U, V, Why) :-
    reads(X), !, child(P, C), ev(X, C, B, A, D, V0),
    ( memberchk(V0, [refuted, contradiction]) -> V = V0, Why = C ; past_unknown(Xs, P, B, A, D, U, V, Why) ).
past_unknown(_, _, _, _, _, U, unknown, U).

% unheld(+ConditionVerdict, +ConditionWhy, -Verdict, -Why): the verdict of an implication whose condition isn't proved. It holds
% where the condition is refuted, and takes the condition's verdict where that is unknown or a contradiction.
unheld(refuted, _, proved, none) :- !.
unheld(VC, WC, VC, WC).

reading(not, _, [Xs], P, B, A, D, V, Why) :- conj(Xs, P, B, [negated|A], D, V0, Why), naf(V0, V).
reading(if_then, _, [Cs, Xs], P, B, A, D, V, Why) :-
    conj(Cs, P, B, A, D, VC, WC),
    ( VC == proved -> conj(Xs, P, B, A, D, V, Why) ; unheld(VC, WC, V, Why) ).
reading(any_of, _, [Alternatives], P, B, A, D, V, Why) :- any(Alternatives, P, B, A, D, refuted, none, V, Why).
reading(all_of, _, [Statements], P, B, A, D, V, Why) :- each(Statements, P, B, A, D, V, Why).
% unknown_whether: proved where its statements are unknown, and refuted where they have any other verdict, with the part that
% determined that verdict.
reading(unknown_whether, _, [Xs], P, B, A, D, V, Why) :- conj(Xs, P, B, A, D, V0, Why0), ( V0 == unknown -> V = proved, Why = none ; V = refuted, Why = Why0 ).
% refused: proved where its statements are unknown by a refusal that matches what its line states, which the prover reads from the
% part that determined the verdict, since the engine holds a verdict and not a refusal's fields. It is refuted where they have any
% other verdict or another refusal, with the part that determined that, and a contradiction passes through.
reading(refused, N, [Xs], P, B, A, D, V, Why) :-
    conj(Xs, P, B, A, D, V0, Why0),
    (   V0 == contradiction -> V = contradiction, Why = Why0
    ;   V0 == unknown, P = Path-_, effect(refusal, Path, refusal(N, Why0), matched) -> V = proved, Why = none
    ;   V = refuted, Why = Why0
    ).
% A waypoint line that doesn't state a proof is unknown, as a waypoint without a proof is where a line applies it (prove.ts) and where
% its verdict is read without its wayfare (prove-waypoint.ts): only its wayfare reaches its state.
reading(waypoint, _, [], _, _, _, _, unknown, no_proof).
reading(waypoint, _, [Xs], P, B, A, D, V, Why) :- conj(Xs, P, B, [proving|A], D, V, Why).
reading(within, N, [Xs], Q, B, A, D, V, Why) :- Q = P-_, conj(Xs, Q, [N-within(P)|B], A, D, V, Why).
reading(some, N, [Xs], P, B, A, D, V, Why) :-
    members(N, P, B, Found),
    (   Found = rows([]) -> V = refuted, Why = empty
    ;   Found = rows(Ms) -> exists(N, Ms, Xs, P, B, A, D, refuted, none, V, Why)
    ;   Found = partial(Ms) -> exists(N, Ms, Xs, P, B, A, D, unknown, unread, V, Why)
    ;   V = unknown, Why = Found
    ).
reading(every, N, [Xs], P, B, A, D, V, Why) :-
    members(N, P, B, Found),
    (   Found = rows(Ms) -> for_all(N, Ms, Xs, P, B, A, D, V, Why)
    ;   Found = partial(Ms) -> for_all(N, Ms, Xs, P, B, A, D, V0, W0), ( V0 == proved -> V = unknown, Why = unread ; V = V0, Why = W0 )
    ;   V = unknown, Why = Found
    ).
reading(until, N, [Xs], P, B, A, D, V, Why) :- attempts(N, Xs, P, B, A, D, 1, V, Why).
reading(ensure, _, [[apply(M)]], P, B, _, _, V, C) :- !, child(P, C), waypoint(ensure, M, C, B, V).
reading(ensure, _, [_], _, _, _, _, unknown, not_waypoint).

any([], _, _, _, _, W, Why, W, Why).
any([Xs|Rest], P, B, A, D, W, WW, V, Why) :-
    conj(Xs, P, B, A, D, V0, W0),
    ( V0 == proved -> V = proved, Why = none ; worse(W, WW, V0, W0, W1, WW1), any(Rest, P, B, A, D, W1, WW1, V, Why) ).

% each: the statements `and` joins, each proved in order; the first that isn't proved determines the verdict.
each([], _, _, _, _, proved, none).
each([Xs|Rest], P, B, A, D, V, Why) :-
    conj(Xs, P, B, A, D, V0, W0),
    ( V0 == proved -> each(Rest, P, B, A, D, V, Why) ; V = V0, Why = W0 ).

% members(+Node, +Parent, +Bindings, -Found): Found is rows(Ms), the members of a quantifier's closed set, partial(Ms), those its caller reads
% where the set can hold one it can't read, or refused(Reason). A member the caller can't read could prove `some` and refute `every`, so neither is decided by there being none.
members(N, P-_, B, Found) :- effect(members, P, members(N, B), Found).

exists(_, [], _, _, _, _, _, W, Why, W, Why).
exists(N, [M|Ms], Xs, P, B, A, D, W, WW, V, Why) :-
    conj(Xs, P, [N-M|B], A, D, V0, W0),
    ( V0 == proved -> V = proved, Why = none ; worse(W, WW, V0, W0, W1, WW1), exists(N, Ms, Xs, P, B, A, D, W1, WW1, V, Why) ).

for_all(_, [], _, _, _, _, _, proved, none).
for_all(N, [M|Ms], Xs, P, B, A, D, V, Why) :-
    conj(Xs, P, [N-M|B], A, D, V0, W0),
    ( V0 == proved -> for_all(N, Ms, Xs, P, B, A, D, V, Why) ; V = V0, Why = W0 ).

% until: prove the statements again after each wait, until they hold or the wait reports the deadline passed.
attempts(N, Xs, P, B, A, D, K, V, Why) :-
    conj(Xs, P, B, A, D, V0, _),
    (   V0 == proved -> V = proved, Why = none
    ;   P = Path-_, effect(wait, Path, wait(N, K), Waited),
        ( Waited == again -> K1 is K + 1, attempts(N, Xs, P, B, A, D, K1, V, Why) ; V = V0, Why = expired )
    ).

% waypoint(+Mode, +Node, +Path, +Bindings, -Verdict): the waypoint a node applies, which the waypoint effect proves in
% TypeScript: in a proof (prove), a goal of the reasoner; under a negation (check), P alone; in ensure, P ∨ (¬P ∧ [A]P); and in a
% line run alone (run), P ∨ [A],
% where the wayfare A runs between the reasoner's proofs of P. The effect returns the verdict.
waypoint(Mode, M, P, B, V) :- effect(waypoint, P, waypoint(Mode, M, B), proved(V)).

% Requests as JSON-ready dicts.
request_json(call(N, B), _{node: N, bindings: Bs}) :- bindings_json(B, Bs).
request_json(open(N, B), _{node: N, bindings: Bs}) :- bindings_json(B, Bs).
request_json(members(N, B), _{node: N, bindings: Bs}) :- bindings_json(B, Bs).
request_json(close(N, V, Why), _{node: N, verdict: V, why: W}) :- ( is_list(Why) -> W = Why ; term_to_atom(Why, W) ).
request_json(waypoint(Mode, N, B), _{mode: Mode, node: N, bindings: Bs}) :- bindings_json(B, Bs).
request_json(wait(N, K), _{node: N, attempt: K}).
request_json(refusal(N, Why), _{node: N, why: W}) :- ( is_list(Why) -> W = Why ; term_to_atom(Why, W) ).

% A binding is a quantifier's member or the position of a context a node opened, innermost first.
bindings_json(B, Bs) :- maplist(binding_json, B, Bs).
binding_json(N-within(P), _{node: N, within: P}) :- !.
binding_json(N-args(As), _{node: N, args: Js}) :- !, maplist(argument_json, As, Js).
binding_json(N-M, _{node: N, member: M}).
argument_json(Name-Value, _{name: Name, value: Value}).
