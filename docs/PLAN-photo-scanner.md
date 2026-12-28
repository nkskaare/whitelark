# Plan: the photo scanner

Status: draft, 2026-12-28. Nothing is built. The decisions below wait for the maintainer.

Photos on routes are built and off (`docs/PLAN-route-photos.md`). They stay off in the cloud until a scanner looks at each one. This is the plan for it: a
program apart from the app and its Workers, which asks for waiting photos and says "clear" or "refused". How they talk is built, and is in
`services/accounts/README.md`, "The scanner".

What is said here of services and law was looked up on 2026-12-27 and 28, mostly in search results. Nothing was tried, and **none of it is legal advice**.

## What it must do

1. **Find known pictures of child abuse.** On every photo that comes to a server, private ones too: we must not store them.
2. **Find nudity, violence and the like.** Only on photos to be shared. What someone keeps for themselves is not ours to judge.
3. **Let a person decide** when the machine is unsure.
4. **Fail closed.** A service that doesn't answer, a picture that can't be read, a bug: the photo waits.
5. **Know as little as it can.** Never whose a photo is, where it was taken or its caption.

It doesn't look for faces or number plates. The sharing rules ask people to leave those out, and others can report them.

## How it works

A small Worker, run every five minutes:

1. Asks which photos wait, and takes about 20 that it isn't already done with.
2. Gets **both** sizes of each, as they can be different pictures, and checks that they match the `hash`.
3. Asks the matching service about both. A match: `refused`, and the steps under "When there is a match".
4. For a photo to be shared: asks the picture model about both. Clearly fine: `clear`. Clearly not: `refused`. Between: a person.
5. For a private photo with no match: `clear`.

It has a small database of its own: the photo's key, what was found, when it was first seen, and whether a person must look. No pictures. Rows go 30 days
after the verdict.

**The review page** shows the unsure ones, one at a time, blurred until tapped, with "Clear" and "Refuse". It is behind a sign-in of its own (Cloudflare Access),
not the app's accounts. A match from step 3 is **never** shown there.

**Watching it:** a mail when a photo has waited more than a day, when a service has failed for an hour, and at once for a match. The log has counts and reasons, never keys or
pictures (`packages/log`).

## What to use

### Matching known pictures

| Service                                                                 | What we found                                                                                                                                   |
| ----------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| [PhotoDNA Cloud Service](https://www.microsoft.com/en-us/photodna)      | Microsoft. Free once they have approved you, a limited number a month, no support or promise of uptime. A web API, so a Worker can ask it       |
| [Image Intercept](https://www.iwf.org.uk/imageintercept)                | The Internet Watch Foundation. For small businesses that qualify, made with the UK's rules in mind. Whether a Norwegian free app qualifies: ask |
| [Arachnid Shield](https://projectarachnid.ca/en/api/accounts/register/) | The Canadian Centre for Child Protection. One asks for an account. Price and terms not found                                                    |

**Proposal:** apply to all three now, and use the first that says yes. The rest of the scanner can't go live without one. Each sees our pictures or their
fingerprints: ask which, where that is handled, and for how long it is kept. It goes in `PRIVACY.md`.

Matching finds only pictures already known. New ones, and made-up ones, it misses. That is why shared photos also get step 4, and why reports must work.

### Nudity and violence

| Way                                   | For                                                  | Against                                                                          |
| ------------------------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------- |
| A vision model on Workers AI          | Same place as the rest, no new company sees pictures | Not made for this: it must be tried on many pictures before we trust it          |
| A moderation service (Hive, Clarifai) | Made for this, gives a number per kind               | Costs, and one more company that gets the pictures                               |
| An open model that we run             | Nothing leaves us, and a self-hoster can use it      | Needs a machine: too heavy for a Worker. Check each model's licence and accuracy |

**Proposal:** try Workers AI first, on about 500 open-licensed pictures: mountain photos, people in swimwear and base layers, wounds and dead animals (an avalanche
trip has those), and nudity from a published test set for adults. Keep it if it misses almost nothing and sends less than about one in twenty to a person. Else a moderation service.

At the [prices we found](https://developers.cloudflare.com/workers-ai/platform/pricing/) (Llama 3.2 Vision, $0.049 per million tokens in, at most about 6400 for a picture by an older
draft of that page), 1000 photos in both sizes cost well under a dollar. Check before building.

**At first, a person looks at every shared photo,** whatever the model says. That is little work while few share, and shows how good the model is. Stop when
it has agreed with the person on the last few hundred.

## When there is a match

The hardest part, and mostly not code. **It must be written down and agreed before photos are turned on.**

- **Nobody opens, copies or sends the picture on.** Having it can itself be a crime. The mail says that there is a match, with the photo's key, and no more.
- **Tell the police.** In Norway that is Kripos. We found no duty in Norwegian law for a service to report, but plans to look at one. The EU's Digital Services Act
  (article 18) does ask every hosting service, [of any size](https://bka.de/EN/OurTasks/Remit/CentralAgency/DigitalServicesAct/FAQS/FAQS_node.html), to report suspected crimes that threaten someone's life or safety. Whether
  and from when it holds in Norway is for the legal check.
- **Whose it is** is looked up by the maintainer in the accounts' database, by the photo's key, and given to the police only as they ask for it. The scanner never knows.
- **Matches can be wrong.** So the account isn't closed by itself. What it may do meanwhile is for the legal check.

## What must change in what is built

Found while writing this. All in `services/accounts`:

1. **Private or shared.** The scanner can't see which it is, and `clear` means the same for both. Shared photos will be copies (step 5 of the photo plan), and each copy must
   wait anew. The list of waiting ones then says `"for": "own"` or `"shared"`. Without this, a photo that only passed the match could be shown to everyone.
2. **Keeping evidence.** An owner who deletes a refused photo, or their account, deletes the pictures too. If the law wants them kept, a refusal for a match must hold them back from that,
   out of everyone's reach. If it wants them gone, they should go at once. Now it is neither.
3. **A reason with a refusal** (`match` or `content`), so that the two can be treated differently. The owner is told no more than "Refused" for a match.
4. **Being told why, and objecting.** Someone whose shared photo is refused for its content should get the reason and a way to ask again. The DSA asks for this too, as we understand it.
5. **Looking again.** The lists of known pictures grow, but the scanner can only read photos that wait. Later: a way to put old ones through the match again, without hiding them meanwhile.

## Before it goes live

- One matching service has said yes, and its terms are read.
- Someone who knows the law has answered: must we report, to whom, what do we keep and for how long, may we scan private photos, what must people be told, and does the DSA hold for us?
  The [EU's rules on scanning messages](https://www.europarl.europa.eu/doceo/document/TA-10-2026-0266_EN.html) changed in 2026. They are about messaging services, so likely not about us: ask.
- An assessment of the privacy risks is written (the GDPR's DPIA), and `PRIVACY.md` names each company that sees a photo.
- At least one person besides the maintainer can review and knows what to do with a match.
- Two weeks with invited people only.

## Tests

- **Never with real abuse material,** not even to see that it works. Ask the service for its test pictures.
- Against the real accounts Worker, in memory, as the photo sync's tests do: a match, no match, unsure, each service down, a wrong answer from it, a picture deleted
  on the way, a small picture that differs from the large one, a verdict sent twice.
- For every failure, the same check: the photo still waits.

## Decisions

Proposed, to be confirmed:

1. **Where the code lives:** `services/scanner` in this repo, deployed by itself with its own keys. Apart from the Worker and the app, but open, so a self-hoster can run it with their own
   approval from a matching service. The other way is a repo of its own.
2. **Private photos:** only matched against known pictures. Shared ones: everything.
3. **Matching service:** apply to all three, use the first that says yes.
4. **Picture model:** Workers AI if the trial is good enough, else a moderation service.
5. **A person looks at every shared photo at first.**
6. **Who reviews,** besides the maintainer? Without a name here, shared photos can't start.

## Steps

1. **Apply** for the matching services, and ask the legal questions. Only the maintainer can do this, and it likely takes longest.
2. **The changes in the accounts Worker** (1 to 3 above).
3. **The scanner with matching only,** tested against a stand-in service. With an approved service and the legal check, **private photo sync can go live here.**
4. **The model:** the trial, then the choice.
5. **The review page,** the reasons and objections.
6. **Shared photos** (step 5 of `docs/PLAN-route-photos.md`), then the two weeks with invited people.
