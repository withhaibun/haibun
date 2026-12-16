% The logic engine's program. A line's proof is one query, and each effect it reaches is one more. prove/3 starts a
% Prolog engine, named by the line, that evaluates the line's term. Where the proof reaches an effect (a built-in call, a
% record's opening or closing, a quantifier's members, a waypoint, or a wait), effect/4 yields the request and the query returns it. The pipeline performs the effect, and resume/3 posts its outcome to the line's
% engine, which continues from the effect. The engine holds its own stacks between queries, so a query never holds the runtime
% across an await, the proofs of several callers interleave at each effect, and a query evaluates only the part of the
% proof after the effect it resumes, however many effects its line performed.
%
% A verdict is proved, refuted, unknown or contradiction. A built-in that passed is proved, one that failed is refuted,
% one that couldn't run is unknown, and one that read its statement both holds and doesn't is a contradiction. Negation is
% negation as failure scoped to the outcomes of its line: a query reads only the outcome of the effect its own line
% performed. The engine doesn't hold facts: a quantifier reads its closed set of members through an effect, and TypeScript
% proves a waypoint over the reasoner. Each part of a proof, once it ends, is asserted as part/5, which only the N3 export
% reads.
:- module(haibun, [prove/3, resume/3, forget/1, n3_export/2]).
:- use_module(library(lists)).
:- use_module(library(apply)).
:- use_module(library(pairs)).

:- dynamic part/5.

% One bound holds every proof but until's: the depth of nested readings and the repetitions of whenever. until is bounded by
% its deadline alone.
max_depth(1000).

% prove(+Top, +TermText, -Outcome): Outcome is _{verdict} where the line's proof ended, or the effect it needs.
prove(Top, TermText, Outcome) :-
    term_string(Term, TermText),
    engine_create(Done, top(Top, Term, Done), _, [alias(Top)]),
    engine_next(Top, Answer),
    outcome(Answer, Outcome).

top(T, Term, done(V)) :- ev(T, top, Term, [], [], [], 0, V).

% resume(+Top, +OutcomeText, -Outcome): continues the line's proof with the outcome of the effect it needed.
resume(Top, OutcomeText, Outcome) :- term_string(O, OutcomeText), engine_post(Top, O, Answer), outcome(Answer, Outcome).

outcome(done(V), _{verdict: V}) :- !.
outcome(need(K, P, R), _{need: K, path: P, request: RJ}) :- request_json(R, RJ).

% forget(+Top): removes the line's engine and the parts of its proof once its proof ended.
forget(Top) :- ( is_engine(Top) -> engine_destroy(Top) ; true ), retractall(part(Top, _, _, _, _)).

effect(K, P, R, O) :- engine_yield(need(K, P, R)), engine_fetch(O).

% child(+Parent, -Child): the next position under a node, Path-Counter, so a reading that proves its statements again takes
% new positions. The counter is a term in the node's frame.
child(P-Counter, C) :- arg(1, Counter, N0), N is N0 + 1, nb_setarg(1, Counter, N), append(P, [N], C).

outcome_verdict(passed, proved).
outcome_verdict(failed, refuted).
outcome_verdict(refused, unknown).
outcome_verdict(contradicted, contradiction).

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

% ev(+Top, +Group, +Term, +Path, +Bindings, +Ancestors, +Depth, -Verdict): Group names the part of its parent's reading the
% term is proved in, which the N3 export reads.
% all(Xs): the statements a step states, proved in order under the step's own record, which is open while its action runs.
ev(T, G, all(Xs), P, B, A, D, V) :- !, conj(T, G, Xs, P-c(0), B, A, D, V, _).
ev(T, G, read(N), P, B, A, D, V) :- !, ev(T, G, call(N), P, B, A, D, V).
ev(T, G, call(N), P, B, _, _, V) :- !, effect(call, P, call(N, B), O), outcome_verdict(O, V), assertz(part(T, P, G, call(N, V), B)).
ev(T, G, apply(M), P, B, A, _, V) :- !, apply_mode(A, Mode), waypoint(T, Mode, M, P, B, V), assertz(part(T, P, G, node(apply, M, V), B)).
ev(T, G, Term, P, B, A, D, V) :-
    Term =.. [F, N | Args],
    effect(open, P, open(N, B), Opened),
    (   Opened == refused -> V = unknown
    ;   D1 is D + 1, max_depth(Max),
        ( D1 > Max -> V = unknown, Why = depth(Max) ; reading(F, N, Args, T, P-c(0), B, A, D1, V, Why) ),
        close(P, N, V, Why)
    ),
    assertz(part(T, P, G, node(F, N, V), B)).

% apply_mode(+Ancestors, -Mode): how a waypoint a line applies is proved. In a waypoint's proof it is a goal of the reasoner
% (prove). Under a negation its proof alone is read (check), so a negation never runs a wayfare. Elsewhere its proof is read, and
% its wayfare runs where the proof doesn't hold (run).
apply_mode(A, prove) :- memberchk(proving, A), !.
apply_mode(A, check) :- memberchk(negated, A), !.
apply_mode(_, run).

% close(+Path, +Node, +Verdict, +Why): closes a node's record with its verdict and, where it isn't proved, the path of the
% part that determined it or the reason the engine states.
close(P, N, V, Why0) :- ( V == proved -> Why = none ; Why = Why0 ), effect(close, P, close(N, V, Why), _).

% conj(+Top, +Group, +Statements, +Parent, +Bindings, +Ancestors, +Depth, -Verdict, -Why): Why is the position of the
% statement that determined a verdict other than proved. A reading reads its node as Parent, Path-Counter.
conj(_, _, [], _, _, _, _, proved, none).
conj(T, G, [X|Xs], P, B, A, D, V, Why) :-
    child(P, C), ev(T, G, X, C, B, A, D, V0),
    (   V0 == proved -> conj(T, G, Xs, P, B, A, D, V, Why)
    ;   V0 == unknown -> past_unknown(T, G, Xs, P, B, A, D, C, V, Why)
    ;   V = V0, Why = C
    ).

% past_unknown(..., +Unknown, -Verdict, -Why): the statements after one that is unknown, at position Unknown. Each that only
% reads is still proved, and the first that is refuted or a contradiction determines the verdict, since the conjunction doesn't
% hold whatever the unknown statement's verdict. The first statement that isn't a read ends the proof, so no action runs after
% an unknown, and the verdict stays unknown.
past_unknown(T, G, [X|Xs], P, B, A, D, U, V, Why) :-
    reads(X), !, child(P, C), ev(T, G, X, C, B, A, D, V0),
    ( memberchk(V0, [refuted, contradiction]) -> V = V0, Why = C ; past_unknown(T, G, Xs, P, B, A, D, U, V, Why) ).
past_unknown(_, _, _, _, _, _, _, U, unknown, U).

% unheld(+ConditionVerdict, +ConditionWhy, -Verdict, -Why): the verdict of an implication or a repetition whose condition isn't
% proved. It holds where the condition is refuted, and takes the condition's verdict where that is unknown or a contradiction.
unheld(refuted, _, proved, none) :- !.
unheld(VC, WC, VC, WC).

reading(not, _, [Xs], T, P, B, A, D, V, Why) :- conj(T, all, Xs, P, B, [negated|A], D, V0, Why), naf(V0, V).
reading(where, _, [Cs, Xs], T, P, B, A, D, V, Why) :-
    conj(T, condition(1), Cs, P, B, A, D, VC, WC),
    ( VC == proved -> conj(T, action(1), Xs, P, B, A, D, V, Why) ; unheld(VC, WC, V, Why) ).
reading(any_of, _, [Alternatives], T, P, B, A, D, V, Why) :- any(T, Alternatives, P, B, A, D, refuted, none, V, Why).
reading(all_of, _, [Statements], T, P, B, A, D, V, Why) :- each(T, Statements, P, B, A, D, V, Why).
% unknown_whether: proved where its statements are unknown, and refuted where they have any other verdict, with the part that
% determined that verdict.
reading(unknown_whether, _, [Xs], T, P, B, A, D, V, Why) :- conj(T, all, Xs, P, B, A, D, V0, Why0), ( V0 == unknown -> V = proved, Why = none ; V = refuted, Why = Why0 ).
% refused: proved where its statements are unknown by a refusal that matches what its line states, which the prover reads from the
% part that determined the verdict, since the engine holds a verdict and not a refusal's fields. It is refuted where they have any
% other verdict or another refusal, with the part that determined that, and a contradiction passes through.
reading(refused, N, [Xs], T, P, B, A, D, V, Why) :-
    conj(T, all, Xs, P, B, A, D, V0, Why0),
    (   V0 == contradiction -> V = contradiction, Why = Why0
    ;   V0 == unknown, P = Path-_, effect(refusal, Path, refusal(N, Why0), matched) -> V = proved, Why = none
    ;   V = refuted, Why = Why0
    ).
% A waypoint line that doesn't state a proof is unknown, as a waypoint without a proof is where a line applies it (prove.ts) and where
% its verdict is read without its wayfare (prove-waypoint.ts): only its wayfare reaches its state.
reading(waypoint, _, [], _, _, _, _, _, unknown, no_proof).
reading(waypoint, _, [Xs], T, P, B, A, D, V, Why) :- conj(T, all, Xs, P, B, [proving|A], D, V, Why).
reading(within, N, [Xs], T, Q, B, A, D, V, Why) :- Q = P-_, conj(T, all, Xs, Q, [N-within(P)|B], A, D, V, Why).
reading(some, N, [Xs], T, P, B, A, D, V, Why) :-
    members(N, P, B, Found),
    (   Found = rows([]) -> V = refuted, Why = empty
    ;   Found = rows(Ms) -> exists(T, N, Ms, Xs, P, B, A, D, refuted, none, V, Why)
    ;   V = unknown, Why = Found
    ).
reading(every, N, [Xs], T, P, B, A, D, V, Why) :-
    members(N, P, B, Found),
    ( Found = rows(Ms) -> for_all(T, N, Ms, Xs, P, B, A, D, V, Why) ; V = unknown, Why = Found ).
reading(whenever, _, [Cs, Xs], T, P, B, A, D, V, Why) :- repeat_while(T, Cs, Xs, P, B, A, D, 1, V, Why).
reading(until, N, [Xs], T, P, B, A, D, V, Why) :- attempts(T, N, Xs, P, B, A, D, 1, V, Why).
reading(ensure, _, [[apply(M)]], T, P, B, _, _, V, C) :- !, child(P, C), waypoint(T, ensure, M, C, B, V), assertz(part(T, C, all, node(apply, M, V), B)).
reading(ensure, _, [_], _, _, _, _, _, refuted, not_waypoint).

any(_, [], _, _, _, _, W, Why, W, Why).
any(T, [Xs|Rest], P, B, A, D, W, WW, V, Why) :-
    conj(T, all, Xs, P, B, A, D, V0, W0),
    ( V0 == proved -> V = proved, Why = none ; worse(W, WW, V0, W0, W1, WW1), any(T, Rest, P, B, A, D, W1, WW1, V, Why) ).

% each: the conjunction of `all of`, each statement proved in order; the first that isn't proved determines the verdict.
each(_, [], _, _, _, _, proved, none).
each(T, [Xs|Rest], P, B, A, D, V, Why) :-
    conj(T, all, Xs, P, B, A, D, V0, W0),
    ( V0 == proved -> each(T, Rest, P, B, A, D, V, Why) ; V = V0, Why = W0 ).

% members(+Node, +Parent, +Bindings, -Found): Found is rows(Ms), the members of a quantifier's closed set, or refused(Reason).
members(N, P-_, B, Found) :- effect(members, P, members(N, B), Found).

exists(_, _, [], _, _, _, _, _, W, Why, W, Why).
exists(T, N, [M|Ms], Xs, P, B, A, D, W, WW, V, Why) :-
    conj(T, all, Xs, P, [N-M|B], A, D, V0, W0),
    ( V0 == proved -> V = proved, Why = none ; worse(W, WW, V0, W0, W1, WW1), exists(T, N, Ms, Xs, P, B, A, D, W1, WW1, V, Why) ).

for_all(_, _, [], _, _, _, _, _, proved, none).
for_all(T, N, [M|Ms], Xs, P, B, A, D, V, Why) :-
    conj(T, all, Xs, P, [N-M|B], A, D, V0, W0),
    ( V0 == proved -> for_all(T, N, Ms, Xs, P, B, A, D, V, Why) ; V = V0, Why = W0 ).

% whenever: repeat the action while the condition is proved, within the bound.
repeat_while(_, _, _, _, _, _, _, K, unknown, depth(Max)) :- max_depth(Max), K > Max, !.
repeat_while(T, Cs, Xs, P, B, A, D, K, V, Why) :-
    conj(T, condition(K), Cs, P, B, A, D, VC, WC),
    (   VC == proved ->
        conj(T, action(K), Xs, P, B, A, D, VX, WX),
        ( VX == proved -> K1 is K + 1, repeat_while(T, Cs, Xs, P, B, A, D, K1, V, Why) ; V = VX, Why = WX )
    ;   unheld(VC, WC, V, Why)
    ).

% until: prove the statements again after each wait, until they hold or the wait reports the deadline passed.
attempts(T, N, Xs, P, B, A, D, K, V, Why) :-
    conj(T, proof(K), Xs, P, B, A, D, V0, _),
    (   V0 == proved -> V = proved, Why = none
    ;   P = Path-_, effect(wait, Path, wait(N, K), Waited),
        ( Waited == again -> K1 is K + 1, attempts(T, N, Xs, P, B, A, D, K1, V, Why) ; V = V0, Why = expired )
    ).

% waypoint(+Top, +Mode, +Node, +Path, +Bindings, -Verdict): the waypoint a node applies, which the waypoint effect proves in
% TypeScript: in a proof (prove), a goal of the reasoner; under a negation (check), P alone; in ensure, P ∨ (¬P ∧ [A]P); and in a
% line run alone (run), P ∨ [A],
% where the wayfare A runs between the reasoner's proofs of P. The effect returns the verdict and the parts of the proofs, each
% part(Path, Group, Kind, Bindings), which the N3 export reads.
waypoint(T, Mode, M, P, B, V) :- effect(waypoint, P, waypoint(Mode, M, B), proved(V, Parts)), forall(member(part(C, G, K, Bs), Parts), assertz(part(T, C, G, K, Bs))).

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

% n3_export(+Top, -Export): a line's proof as the N3 export writes it, a JSON-ready dict of its parts and its rules. Each part is
% a call or a node at its path, with its node, its verdict and its bindings. Each rule derives a node proved from the conditions
% of its reading over its parts. A wayfare stays out of the rules, so a node that proves its statements again (ensure, a waypoint
% and until) derives from the parts of its last proof, and whenever derives from its actions and the negation of its last condition.
n3_export(T, _{parts: Ps, rules: Rs}) :-
    findall(Part, ( part(T, P, _, K, B), part_json(P, K, B, Part) ), Ps),
    findall(_{head: P, body: Js}, ( part(T, P, _, node(F, _, V), _), children(T, P, Cs), n3_rule(F, V, Cs, Body), maplist(condition_json, Body, Js) ), Rs).

part_json(P, call(N, V), B, _{path: P, node: N, verdict: V, bindings: Bs}) :- bindings_json(B, Bs).
part_json(P, node(F, N, V), B, _{path: P, node: N, verdict: V, reading: F, bindings: Bs}) :- bindings_json(B, Bs).

condition_json(notIncludes(Ps), _{notIncludes: Ps}) :- !.
condition_json(P, _{path: P}).

% children(+Top, +Path, -Children): each part directly under Path as Group-Position, in the order of their positions.
children(T, P, Cs) :- findall(N-(G-C), ( part(T, C, G, _, _), append(P, [N], C) ), Keyed), keysort(Keyed, Sorted), pairs_values(Sorted, Cs).

% n3_rule(+Reading, +Verdict, +Children, -Body): the conditions of each rule a node exports, one solution per rule. A part's unknown
% verdict isn't an EARL outcome a rule's condition reads, so unknown_whether exports a rule without a condition where the engine
% proved it, and none otherwise, and a negation that passes an unknown or a contradiction through doesn't export a rule.
n3_rule(unknown_whether, V, _, []) :- !, V == proved.
% A refusal isn't an EARL outcome a rule's condition reads either, and its match is the prover's, so refused exports as
% unknown_whether does.
n3_rule(refused, V, _, []) :- !, V == proved.
n3_rule(not, V, _, _) :- memberchk(V, [unknown, contradiction]), !, fail.
n3_rule(F, _, Cs, Body) :- n3_reading(F, Cs, Body).

% n3_reading(+Reading, +Children, -Body): the conditions of each rule a node's reading exports, one solution per rule.
n3_reading(not, Cs, [notIncludes(Ps)]) :- !, in_group(_, Cs, Ps).
n3_reading(where, Cs, Body) :- !, in_group(condition(_), Cs, Conds), in_group(action(_), Cs, Acts), ( Body = [notIncludes(Conds)] ; append(Conds, Acts, Body) ).
n3_reading(F, Cs, [C]) :- memberchk(F, [any_of, some]), !, member(_-C, Cs).
n3_reading(F, Cs, Ps) :- memberchk(F, [apply, until]), !, last_group(proof, Cs, G), in_group(G, Cs, Ps).
n3_reading(whenever, Cs, [notIncludes(Conds)|Acts]) :- !, last_group(condition, Cs, G), in_group(G, Cs, Conds), in_group(action(_), Cs, Acts).
n3_reading(_, Cs, Ps) :- in_group(_, Cs, Ps).

in_group(G, Cs, Ps) :- findall(C, member(G-C, Cs), Ps).
last_group(K, Cs, G) :- findall(I, ( member(G0-_, Cs), G0 =.. [K, I] ), Is), ( max_list(Is, Max) -> G =.. [K, Max] ; G = none ).
