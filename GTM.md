# How I'd get the first 100 users

I'd start with the engineering lead at a seed-stage company that sells customer support software to other businesses. Their team put a chatbot in front of customers and built a job that tags tickets overnight. Chances are they used the same model for both because it was already working.

Say their ticket volume goes up 20% but the API bill doubles. Finance wants to know why. I can imagine the engineering lead searching for "LLM cost per ticket", "cheaper model for ticket classification" or "cached input vs batch pricing". That's the point at which I'd want them to find this calculator.

I'd ask them to enter the bot and the tagging job separately. Even if they're happy with the model, there's one fairly easy question they can answer. Can the tagging job wait till morning?

## What I'd do in 30 days

I'd count someone once they've run a calculation with their own numbers. Running my sample tells me they were curious. I'd keep that count separate.

**First week.** I'd go through discussions on Hacker News and in the [Latent Space](https://www.latent.space/) community looking for teams who've written about launching a support bot. I'd pick 25, read what each one built and contact the engineer responsible. I'd offer to spend ten minutes going through one bill with them. I'd only need volumes and averages.

Ten people running their own numbers, three sharing a report and one booking a review would be a good first week. If somebody gives up halfway through I'd ask which number they couldn't find.

**Second week.** I'd put the working calculator on [Show HN](https://news.ycombinator.com/showhn.html) with an example people can check themselves. I'd show the same ticket volume twice, once with instant replies and once with overnight processing. I'd also take the direct outreach list up to 100 people if the first 25 respond well.

**Third week.** This is where Meterline has an advantage. Assuming it has teams trialling its routing gateway, I'd ask to join their usage reviews. With each team's permission we could use their actual traffic totals to see what volume they'd be comfortable committing to. I'd exclude existing paying customers from the count.

**Fourth week.** I'd follow up with the teams that asked for a call. Which change did they try? Did the cheaper model pass their tests? I'd want those answers before spending another month promoting the calculator.

## The numbers I'd aim for

| How they found it | My time | Visits | People using their own numbers |
|---|---:|---:|---:|
| Show HN | 10 hours | 400 | 40 |
| Direct outreach | 12 hours | 70 | 35 |
| Gateway reviews | 8 hours | 50 | 25 |
| Total | 30 hours | 520 | 100 |

I'd spend nothing on ads. The biggest stretch here is getting 70 visits from 100 personal messages. I'd check that assumption first. I've included the cost of my time in the [acquisition maths](UNIT_ECONOMICS.md).
