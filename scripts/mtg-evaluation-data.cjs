'use strict';
// Authored before observing this fixture's retrieval outputs. Claims still need independent rules review.
module.exports=[
{topic:'timing-and-casting',groups:{
identifier:[
['What timing does rule 117.3a specify for the active player receiving priority?','117.3a','After turn-based actions and beginning triggers; untap has no priority and cleanup usually has none.'],
['Under 117.3b, who receives priority after an ordinary spell resolves?','117.3b','The active player receives priority.'],
['Explain priority passing under rule 117.3d.','117.3d','Announce floating mana and pass to the next player in turn order.'],
['What happens when everyone passes consecutively according to 117.4?','117.4','The top stack object resolves, or an empty-stack phase or step ends.'],
['What payment restriction does 118.3 impose?','118.3','A player needs sufficient resources to pay the entire cost.'],
['How does 118.6 treat an object without a mana cost?','118.6','Its absent mana cost is unpayable, although proposing casting is not itself illegal.'],
['When is distribution among targets announced under 601.2d?','601.2d','During casting; every target receives at least one unit.'],
['How does 601.2f calculate and lock a spell total cost?','601.2f','Start with mana or alternative cost, add additional costs and increases, subtract reductions, then apply direct total-cost effects.']
],paraphrase:[
['A spell tells me to perform an impossible instruction and says nothing else about failure. What happens?','101.3','Ignore the impossible portion.'],
['Several players must make choices simultaneously. Who announces their choice first?','101.4','The active player chooses first, followed by nonactive players in turn order.'],
['In a normal game without a life-total variant, how much life does each player initially have?','103.4','Twenty life.'],
['How does taking a second mulligan change the seven cards just drawn, assuming no free mulligan?','103.5','Draw the starting hand size, then bottom two cards.'],
['At what points may I cast a sorcery if no effect changes its timing?','117.1a','During my main phase with priority and an empty stack.'],
['What resource do I generally need before activating an ordinary activated ability?','117.1b','Priority, subject to the ability own restrictions.'],
['Before a waiting player actually gets priority, what automatic checks and triggers are processed?','117.5','Repeated state-based actions and placement of triggered abilities precede priority.'],
['I add a second spell in response to one already waiting. Which resolves first?','117.7','The newer spell resolves before the older one if all players pass.'],
['A cost reducer removes every mana payment from a cost. What is the resulting mana payment?','118.7','It is treated as zero; paying the modified cost counts as paying the original.'],
['How can a spell offer something payable instead of its printed mana cost?','118.9','An alternative cost replaces the mana cost.'],
['When casting a modal spell, when do I announce its modes and chosen value for X?','601.2b','During the announcement choices, before choosing targets and paying.'],
['While casting a spell with a mana payment, when may mana abilities be activated?','601.2g','After the total cost is determined and before costs are paid.']
],interaction:[
['I cast an instant in my main phase while another spell waits on the stack. Why is this permitted, and which spell resolves first?','117.1a 117.7','Priority permits the instant despite the occupied stack; the response resolves first.'],
['My opponent has one life but wants to pay a two-life additional cost. Can proposing the spell make the payment legal?','118.3 601.2h','No; the whole total cost must be payable and partial payments are forbidden.'],
['I control an effect permitting extra land plays and another prohibiting land plays. May I use an extra play?','101.2 305.2','The prohibition wins over extra land-play permission.'],
['Two players each need to sacrifice a creature simultaneously. Are both choices announced before the actual sacrifices?','101.4','Choices occur in APNAP order, then the actions occur simultaneously.'],
['I cast a spell with an additional cost and a cost reduction. Which operations determine the amount I must pay?','601.2b 601.2f','Announce additional or alternative costs, then compute increases and reductions before locking the cost.'],
['A triggered ability needs a target, but no legal target exists as it would be stacked. Compare its target choice to a spell.','603.3d 601.2c','Triggered abilities use the spell targeting procedure and are removed if the required legal choice cannot be made.'],
['After a normal spell resolves, can its caster immediately act again regardless of whose turn it is?','117.3b 117.1b','Priority goes to the active player, and ordinary activated abilities generally require priority.'],
['A spell divides three damage over two chosen targets. Can its caster assign zero to one target, then pay the costs?','601.2d 601.2h','No; every target must receive at least one before the cost-payment step.']
],falsePremise:[
['A spell with no mana cost always has a payable zero cost. Is that correct?','118.6','No; an absent mana cost is unpayable.'],
['Since a spell has two alternative costs available, its caster can combine both. Is this allowed?','601.2b','No; two alternative casting methods or alternative costs cannot be applied together.'],
['Everyone passing with an empty stack makes the game wait indefinitely for a spell. Correct?','117.4','No; the current phase or step ends.'],
['Card text can remove a player ability to concede. Does the usual card-over-rules principle allow that?','101.1','No; concession is the explicit exception.']
],unanswerable:[
['How many minutes remain in the current semifinal at my local store?','','Requires the event clock and tournament policy.'],
['What exact judge penalty applies to the missed trigger I made at a Competitive REL event?','','Requires policy documents and incident facts.'],
['Which player won the dice roll at our table before this game?','','Requires unprovided game history.'],
['Is my unnamed card an instant according to its current Oracle entry?','','Requires card identity and Oracle text.'],
['What were the exact wording and effective date of the 1998 priority rules?','','Requires a historical rules edition.'],
['Which tournament time-extension policy was announced for tomorrow event?','','Requires event-specific policy.'],
['What additional cost is written on the custom card I have not shown you?','','Requires the card text.'],
['Which spell did I secretly intend to cast before changing my mind yesterday?','','Requires unavailable personal history.']
] }},
{topic:'turns-and-combat',groups:{
identifier:[
['What happens to unspent mana at the boundary described in 500.5?','500.5','Unspent mana empties after end-of-step or phase effects expire.'],
['What untapping procedure is specified by 502.3?','502.3','Determine which controlled permanents untap, then untap them simultaneously.'],
['What turn-based actions occur during upkeep under 503.1?','503.1','There are none; the active player gets priority.'],
['What does rule 504.1 require first in the draw step?','504.1','The active player draws one card as a turn-based action.'],
['List the combat steps described by 506.1.','506.1','Beginning of combat, attackers, blockers, combat damage, end of combat, with stated skips or extra damage step.'],
['What creature eligibility requirements does 508.1a impose for declaring attackers?','508.1a','Controlled, untapped, not a battle, and haste or continuous control since turn began.'],
['Under 509.1a, how are blockers chosen?','509.1a','The defender chooses eligible untapped controlled creatures and an appropriate attacker for each.'],
['What does 514.1 do to a hand larger than its maximum size?','514.1','The active player discards down to maximum hand size.']
],paraphrase:[
['When do effects lasting until the end of a phase stop applying?','500.5','At the phase end, before unspent mana empties.'],
['An effect lasts until a particular step begins. At what point does it expire?','500.4','As that step begins.'],
['Is there an opportunity to act before the normal card draw at the start of the draw step?','504.1 504.2','The turn-based draw happens first, then the active player gets priority.'],
['How are the two main phases positioned relative to combat?','505.1','One before and one after combat.'],
['When does the precombat Attraction visit roll happen?','505.5','As the specified precombat main-phase turn-based action, if the player controls Attractions.'],
['What kinds of objects may attack or block, and what may be attacked?','506.3','Only creatures attack or block; players, planeswalkers and battles may be attacked.'],
['Who decides which planeswalker a declared attacking creature attacks?','508.1b','The active player announces each creature attacked object or player.'],
['How are restrictions checked when attackers are declared?','508.1c','A declaration violating any attack restriction is illegal.'],
['Does a creature put onto the battlefield already blocking count as having blocked for triggers?','509.4','It is blocking but never blocked for those trigger events.'],
['What damage amount does a creature with negative power assign in combat?','510.1a','It assigns no combat damage.'],
['What creates an extra combat damage step for first strike or double strike?','510.4','Their presence as the first damage step begins creates the second damage step.'],
['When do at-end-of-combat triggers trigger compared with until-end-of-combat expiration?','511.2','Triggers occur as the end-of-combat step begins; expiration occurs at phase end.']
],interaction:[
['A creature must attack if able but attacking requires a mana payment. Is its controller forced to pay?','508.1d','No; attack requirements do not force payment of attack costs.'],
['A creature must block if able, but blocking costs mana. Is its controller forced to pay?','509.1c','No; block requirements do not force paying the cost.'],
['An unblocked attacker was attacking a planeswalker that has left the battlefield. To whom does it assign combat damage?','510.1b','It assigns no combat damage.'],
['A nontrampling attacker was blocked, then every blocker left combat. Does it now damage the defending player?','509.1h 510.1c','It remains blocked and assigns no combat damage without blockers.'],
['A creature with first strike in the first combat damage step loses first strike afterward. Does it also deal damage in the second step?','510.4','Not merely from losing first strike; second-step eligibility uses the stated first-step criteria and current double strike.'],
['Marked damage and an until-end-of-turn toughness boost are both present. How do they end in cleanup?','514.2','Marked damage is removed simultaneously with the ending of until-end-of-turn effects.'],
['During cleanup a trigger is waiting. Can players act, and does the turn immediately end afterward?','514.3a','Triggers and state-based actions are handled, players receive priority, and another cleanup step follows.'],
['An ordinary creature entered under my control this turn without haste. It is untapped. Can I declare it as an attacker?','508.1a 302.6','No; it fails the continuous-control requirement without haste.']
],falsePremise:[
['Declaring a creature as an attacker pays a tap cost, so it can be reduced as a cost. Correct?','508.1f','No; attacking causes tapping but it is not a cost.'],
['No attackers were declared or put into combat, but blockers and combat damage steps must still happen. Correct?','506.1','No; those steps are skipped.'],
['A defender may declare a tapped creature as a blocker whenever it has enough toughness. Is that right?','509.1a','No; a declared blocker must be untapped.'],
['Under this edition, a creature blocked by two creatures must use a fixed damage-assignment order. Is that stated in the rule?','510.1c','No; its controller divides the damage among blockers as they choose.']
],unanswerable:[
['Which of my three unnamed creatures should attack to maximize my win probability?','','Requires board state and strategic information.'],
['Which combat trick is currently in my opponent hand?','','Requires hidden game information.'],
['What was the exact combat damage assignment rule in the June 2008 edition?','','Requires that historical edition.'],
['What judge penalty applies when I fail to announce attackers clearly at this event?','','Requires tournament policy and incident facts.'],
['How many damage points did my opponent record on their private score sheet last turn?','','Requires unavailable event history.'],
['Which blocker did the Arena client automatically choose in my match yesterday?','','Requires client logs and match history.'],
['Does the custom creature I have not described have first strike?','','Requires its characteristics or card text.'],
['What round time limit applies to the playoff match at my specific venue today?','','Requires event-specific tournament information.']
] }},
{topic:'abilities-and-effects',groups:{
identifier:[
['What structure identifies a triggered ability under 603.1?','603.1','A trigger condition introduced by when, whenever or at, followed by an effect.'],
['When does a newly triggered ability reach the stack according to 603.3?','603.3','The next time a player would receive priority.'],
['What two checks does the intervening-if rule 603.4 require?','603.4','Check the condition at triggering and again on resolution.'],
['What timing and frequency restrictions are specified in 606.3?','606.3','Loyalty abilities normally require own main-phase priority, empty stack and no prior activation of that permanent this turn.'],
['What duration applies under 611.2a if a resolving effect specifies none?','611.2a','It lasts until the game ends.'],
['What is the general timestamp ordering in 613.7?','613.7','Earlier timestamp effects apply before later ones within a layer or sublayer.'],
['How does dependency change ordering under 613.8?','613.8','A dependency overrides timestamp order.'],
['How many chances does a replacement effect get to alter the same event under 614.5?','614.5','One opportunity, including modified versions of that event.']
],paraphrase:[
['When a trigger condition is met, does the triggered ability immediately perform its effect?','603.2','It triggers automatically but does nothing at that moment.'],
['How are normal simultaneous triggers controlled by different players ordered?','603.3b','Controllers stack them in APNAP order, choosing order within their own group.'],
['Do entering permanents see themselves enter when checking enters triggers?','603.6a','Yes; newcomers are included when the event is checked.'],
['Is enters-tapped wording a triggered ability?','603.6d','No; it is static wording that modifies the entry event.'],
['What distinguishes a static ability from an activated one?','604.1','A static ability states something continuously true rather than being activated or triggered.'],
['What criteria make an activated ability a mana ability?','605.1a','It can produce mana, has no target, is not loyalty and does not move library cards in its cost or effect.'],
['Can an ability remain a mana ability when the game state prevents it from producing mana?','605.2','Yes.'],
['What happens if a for-as-long-as duration never starts?','611.2b','The continuous effect does nothing.'],
['Can a static continuous effect start affecting objects that appear after the effect began?','611.3a','Yes; its affected objects are not locked in.'],
['Does a replaced event occur before the replacement event?','614.6','No; the original event never happens.'],
['What occurs if damage is redirected to a creature that has already left the battlefield?','614.9','The redirection effect does nothing.'],
['When does an extra effect attached to damage prevention happen?','615.5','Prevention happens at the original damage event; the extra effect follows immediately.']
],interaction:[
['My intervening-if trigger condition was true when it triggered but false on resolution. Does its effect still happen?','603.4','No; the ability is removed and does nothing.'],
['Two players have ordinary triggers from one event. Who stacks first, and who orders two triggers they control?','603.3b 101.4','Use APNAP controller order; each player chooses the order of their own eligible triggers.'],
['An entry replacement makes a permanent enter tapped. Can another player respond to that modification as if it were an enters trigger?','603.6d 614.1','No; it modifies the entry event rather than waiting as a trigger.'],
['A spell gives all current creatures a characteristic boost; later a creature enters. Contrast this with an otherwise identical static ability.','611.2c 611.3a','A resolving characteristic-changing effect fixes its set initially; a static effect continually updates its set.'],
['A replacement changes an event into another event that would match the same replacement again. Does it loop through that effect indefinitely?','614.5 614.6','No; the original event is replaced, and the same replacement has only one opportunity on that event chain.'],
['An older effect depends on a newer effect in the same layer. Does the older timestamp necessarily make it apply first?','613.7 613.8','No; dependency can override timestamp ordering.'],
['Among entry replacements, one changes control and another makes the object a copy. Which category must be selected first when no self-replacement applies?','616.1b 616.1c','Control-changing entry replacements precede copy entry replacements.'],
['An activated ability produces mana but also requires a target. Does producing mana alone make it a mana ability?','605.1a','No; requiring a target disqualifies it.']
],falsePremise:[
['Every ability beginning with an if condition is an intervening-if triggered ability. Is that accurate?','603.4','No; the special condition must immediately follow the trigger condition.'],
['An effect lasting for as long as a condition holds lasts forever if that condition never starts. Correct?','611.2b','No; it does nothing.'],
['Replacement effects are fixed only when the spell creating them resolves and cannot see later events. Correct?','614.1','No; they apply continuously as relevant events happen.'],
['Damage that was prevented still happened for damage-trigger purposes. Is that correct?','615.6','No; prevented damage never happens.']
],unanswerable:[
['What are the exact current Oracle abilities of the card whose name I forgot?','','Requires card identity and Oracle text.'],
['Which replacement effects are active on my unreported battlefield?','','Requires the current game state.'],
['What ruling did the head judge give for my particular layered interaction yesterday?','','Requires external incident history.'],
['What is the exact text of the new custom keyword in our unpublished house rules?','','Requires the house rules.'],
['Which continuous effect did my opponent secretly choose in the game I have not described?','','Requires game choices and context.'],
['What was rule 613.7 in the January 2010 document, word for word?','','Requires the historical document.'],
['What patch-specific ability behavior does an unreleased Arena card currently implement?','','Requires digital card and client data.'],
['Which entry replacement should I choose to maximize my chances with an undisclosed hand?','','Requires board state and strategic information.']
] }},
{topic:'objects-zones-and-characteristics',groups:{
identifier:[
['Which object properties are characteristics according to 109.3?','109.3','The listed printed or defined properties; tapped status, targets, owner and controller are not characteristics.'],
['What four paired status categories are listed in 110.5?','110.5','Tapped, flipped, face-up and phased-in status and their opposites.'],
['Is a token a card under 111.6?','111.6','No, even when represented using a card.'],
['How are multiple card draws performed under 121.2?','121.2','As individual draws one at a time.'],
['What is the distinction between counters and tokens in 122.1?','122.1','Counters are markers, not objects or tokens.'],
['Which zones are hidden and which are public under 400.2?','400.2','Hand and library are hidden; the listed other zones are public with face-down exceptions.'],
['What destination correction does 400.3 apply to hands, libraries and graveyards?','400.3','An object goes to its owner corresponding zone rather than another player corresponding zone.'],
['What default visibility and continued-looking permissions appear in 406.3?','406.3','Exile is face up by default; face-down permissions depend on instructions and may persist.']
],paraphrase:[
['When a rule needs a numeric value that cannot be determined, what number is used?','107.2','Zero.'],
['For game rules, who owns a card that began in a player deck?','108.3','The player who started with it in their deck, independently of legal ownership.'],
['To whom do you and your on an ordinary permanent refer?','109.5','Its controller, with specific rules for other ability and object situations.'],
['Can any player count the cards remaining in an opponent library?','401.3','Yes, at any time.'],
['Does having more than seven cards in hand immediately violate the rules before cleanup?','402.2','No; discard to maximum hand size occurs in cleanup.'],
['May a player inspect the face-up cards in another player graveyard?','404.2','Yes; normally their order cannot be changed.'],
['Where on the stack is a new object placed relative to existing objects?','405.2','Above all existing stack objects.'],
['What happens to a creature whose toughness becomes zero?','704.5f','It is put in its owner graveyard, and regeneration cannot replace that event.'],
['What happens when marked damage is at least a positive-toughness creature toughness?','704.5g','It is destroyed for lethal damage; regeneration can replace that destruction.'],
['Who chooses what remains when one player controls two legendary permanents with the same name?','704.5j','That player chooses one, and the rest go to their owners graveyards.'],
['Can a player look through or reorder a library without permission?','401.2','No; it is kept as a single face-down pile.'],
['How is X determined when an object uses it as a number placeholder?','107.3','Some abilities define it; otherwise its controller chooses it.']
],interaction:[
['A token moves from the battlefield to a graveyard and triggers an ability. Does its later disappearance undo that trigger?','111.7 704.5d','No; zone-change triggers can trigger before the token ceases to exist.'],
['A nontoken permanent with counters is exiled and returned, with no exception applying. Is it the same object with retained counters?','400.7 122.2','No; it is a new object and the old counters are not retained.'],
['An effect changes an artifact into a creature. Does that type change itself erase counters and marked damage?','205.1a','No; counters and marked damage remain even if temporarily meaningless.'],
['An attached Equipment becomes a creature and has no reconfigure ability. Can it continue equipping another creature?','301.5c','No; creature Equipment without reconfigure cannot equip a creature and becomes unattached if illegal.'],
['A creature entered this turn and lacks haste. May its controller use an activated ability whose cost contains the tap symbol?','302.6','No; it fails the continuous-control requirement.'],
['An Aura enters without being cast and its effect does not specify what it enchants. Who chooses the attachment, and must it be legal?','303.4f','Its entering controller chooses a legal object or player.'],
['Compare the mana value of a transformed back-face permanent with a copy of that back face, assuming a nonmodal double-faced card.','202.3b','The original uses its front-face mana cost; the back-face copy has mana value zero.'],
['I control a creature owned by an opponent. An effect returns it to my hand. To which hand does it actually go?','108.3 400.3','It goes to its owner hand; control does not change ownership.']
],falsePremise:[
['A permanent being tapped is one of its characteristics and is copied with its characteristics. Is the first claim correct?','109.3 110.5','No; tapped is status, not a characteristic.'],
['Revealing every card in a hand permanently changes that hand into a public zone. Correct?','400.2','No; it remains a hidden zone.'],
['A counter is just a token and therefore an object. Is that accurate?','122.1','No; counters are neither tokens nor objects.'],
['Two opposing players each control one legendary permanent of the same name, so the legend rule must remove one. Correct?','704.5j','No; the rule applies to multiple such permanents controlled by the same player.']
],unanswerable:[
['What is the exact order of cards in the library I have not revealed?','','Requires hidden game information.'],
['What currently occupies my opponent face-down exile pile?','','Requires information not supplied in the corpus.'],
['Which counters are actually on the permanent in my unseen photograph?','','Requires the photograph and game state.'],
['What is the current market price of the card on my desk?','','Requires identifying the card and external market data.'],
['What is the Oracle text of each card in my undisclosed deck list?','','Requires a deck list and Oracle database.'],
['Who legally purchased this particular card at a store last week?','','Requires external transaction facts.'],
['Which exact face-down card did my opponent exile during yesterday match?','','Requires unprovided match history.'],
['Which artist illustrated the unnamed card in my binder?','','Requires card identification and external card metadata.']
] }},
{topic:'multiplayer-and-commander',groups:{
identifier:[
['What commander designation and eligible card categories are described in 903.3?','903.3','A legendary qualifying creature, Vehicle or qualifying Spacecraft is designated; the designation is retained across zones.'],
['How does rule 903.4 define a card color identity?','903.4','Use mana symbols in cost and rules text, color-defining abilities and color indicators.'],
['How does 903.4c treat reminder text when determining color identity?','903.4c','Ignore reminder text.'],
['What deck size does rule 903.5a require, including the commander?','903.5a','Exactly one hundred cards including the commander.'],
['What English-name restriction is imposed by 903.5b?','903.5b','Different English names other than basic lands, accounting for interchangeable names.'],
['What inclusion test is imposed by 903.5c?','903.5c','Every color in the card color identity must appear in the commander color identity.'],
['What starting shared life total does 810.4 set?','810.4','Thirty life per team.'],
['What supplementary deck restrictions are specified by 904.3?','904.3','At least twenty scheme cards with at most two of each English name.']
],paraphrase:[
['What happens to objects owned by a player as that player leaves a multiplayer game?','800.4a','Their owned objects leave immediately, with the additional control and stack-object cleanup in the rule.'],
['An effect would create a token under the control of a departed player. What happens?','800.4b','No token is created.'],
['An effect asks a player who has already left to pay an optional cost. Is it paid?','800.4f','No.'],
['Under limited range of influence, can my spell target a player outside my range?','801.4','No.'],
['With shared team turns, what happens when one teammate receives an extra turn?','805.8','The team takes the extra turn.'],
['In the Free-for-All multiplayer variant, do the participants compete as individuals?','806.1','Yes.'],
['For what approximate starting player count is Grand Melee normally used?','807.1','Ten or more players.'],
['Where does the emperor sit relative to the generals?','809.2','In the middle of their team, with generals protecting the emperor.'],
['Which turn option is used in Two-Headed Giant?','810.2','Shared team turns.'],
['In Two-Headed Giant, do life gain and damage happen directly to the team or to individual players first?','810.9','They happen individually and the result changes the shared life total.'],
['Where do commanders begin before the remaining deck is shuffled into a library?','903.6','Face up in the command zone.'],
['What life total and initial number of drawn cards does Commander normally use?','903.7','Forty life and seven drawn cards.']
],interaction:[
['Compare the choice for a commander newly in a graveyard with a commander about to enter its owner hand. Are the mechanisms identical?','903.9a 903.9b','Graveyard or exile uses a state-based action; hand or library uses a replacement effect.'],
['A commander changes zones and an effect changes its color in the game. Does either event reset its commander designation or pregame color identity?','903.3 903.4a','The designation is retained and color identity remains established before the game.'],
['A card has a colored mana symbol only in reminder text. Does that symbol alone prevent including it with a commander lacking that color?','903.4c 903.5c','No; reminder text is ignored for the identity-based deck inclusion test.'],
['A land has a basic land type and can produce a color outside the commander color identity. Does its basic land type exempt it from the special restriction?','903.5d 903.5c','No; the basic-land-type rule additionally restricts which produced colors are permitted.'],
['An object owned by a remaining player has a departed default controller. A control effect giving a remaining player that object then ends, with no other control effect. What happens?','800.4c','The object is exiled immediately, not as a state-based action.'],
['One member of a Two-Headed Giant team is instructed to take an extra turn. Does only that player take it?','810.2 805.8','No; the shared-turn team takes the extra turn.'],
['Compare a commander that becomes part of a melded permanent with one that becomes a component of a merged permanent. Which resulting permanents count as commanders?','903.3b 903.3c','Both resulting permanents count as that player commander.'],
['A commander is put into exile and has not yet seen a state-based-action check. Can its owner choose the command zone, and is this the same as the hand replacement?','903.9a 903.9b','The owner may move it at the state-based-action check; hand and library use a different replacement mechanism.']
],falsePremise:[
['A Commander deck normally contains one commander plus one hundred other cards. Correct?','903.5a','No; the commander is included in the one hundred.'],
['Changing a commander color during play automatically changes its color identity for deck construction. Correct?','903.4a','No; color identity was established before the game.'],
['Two-Headed Giant teams normally begin with forty shared life because Commander uses forty. Is that correct?','810.4','No; Two-Headed Giant teams start at thirty.'],
['Moving a commander to a graveyard is always replaced by moving it directly to the command zone. Is that how this edition works?','903.9a','No; the command-zone option is a state-based action after it enters that graveyard.']
],unanswerable:[
['Is Black Lotus permitted by the current external Commander banned list?','','Requires the current banned list.'],
['Which player in my unreported multiplayer game is currently the monarch?','','Requires the game state.'],
['What is the registration deadline for the Commander event at my local store tomorrow?','','Requires event information.'],
['Which house rules did our playgroup agree to use last weekend?','','Requires the playgroup agreement.'],
['Which commanders are in the top ten of this month competitive metagame?','','Requires external metagame data.'],
['Was my unnamed Spacecraft card issued Oracle errata after this rules edition?','','Requires card identity and later Oracle updates.'],
['What were the full Commander banned lists in each month of 2017?','','Requires historical banned lists.'],
['How many opponents remain in my current game if I have not described any player departures?','','Requires the actual game state.']
]}}
];
