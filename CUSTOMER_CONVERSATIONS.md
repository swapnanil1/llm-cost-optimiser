# What I heard from three people who pay for AI

Each conversation lasted 10–15 minutes. Two covered paid API usage. Vikrant told me what he pays for a subscription, and I've kept his feedback separate because I couldn't confirm whether he pays for API calls as well.

## T.A. builds business software at an established startup

T.A.'s team already has clients. They started paying for AI in February 2026, first with GitHub Copilot. They used the OpenAI API for the project and later moved to Codex and Claude. Their customers used to have to bring their own API keys. The product no longer requires that.

The team spends roughly ₹20,000–30,000 a month across OAuth and API-key usage. I don't have a breakdown of how much of that goes towards the API. Apart from trying to save a few tokens, they haven't really looked into reducing the bill.

> “We haven’t really tried to cut costs; we’re happy to pay more when the output is better.”

> “I didn’t think you could reduce the cost and still keep about 99% of the same output.”

> “Sending the simpler tasks to a smaller model makes sense to me.”

What surprised me was how differently he reacted to two versions of the same question. He was sceptical about getting practically the same output for less money. Asking whether the simpler tasks could go to a smaller model made sense to him. He found the estimate plausible on that basis. He didn't try the app himself, so I can't draw any conclusions about how easy he found it to use.

I changed the [FAQ](LANDING_COPY.md) to give people something specific to try. Take the same set of tickets, compare the tags from both models and check the difficult cases separately.

## Swayam builds web and mobile software for schools

Swayam's startup is still early but already has paying clients. His software helps teachers keep parents up to date on how their children are doing. He sells directly to schools, installs the software on their systems or on hosting they pay for, and charges a flat monthly fee.

When a client needed something urgently, he bought extra AI capacity himself. He put his personal API spend at ₹3,000–5,000 a month. He also mentioned ₹5,000–6,000 per client for an AI subscription and usage. I didn't add those figures together because I don't know how much they overlap.

> “I hadn’t believed costs could fall while the output stayed about the same.”

> “I’m more open to savings if the result stays consistent.”

> “As long as it’s doing the same thing and reducing my cost, I’m up for it.”

The bit I hadn't thought about was who pays when a school starts using the software more. The fee stays the same. Swayam covers the AI costs, so a busy month can eat into his margin. Even then, he hadn't tried to cut costs.

I added a [worked example for flat-fee contracts](README.md#check-a-flat-fee-client-contract) to the README. It shows how to isolate one client's usage and see how much of the fee would be left if their requests doubled.

## Additional perspective from Vikrant, a software developer

Vikrant works at a company and is building a side project that a few people are trying out. It's early days and he hasn't registered it as a business. The monthly figure he shared was for Claude.

> “I pay ₹2,000 a month for a Claude subscription.”

> “I haven’t really tried to reduce my AI costs.”

> “I’m comfortable paying for better output, but saving money appeals to me.”

What stood out to me was how easy it is to ask someone what they spend on AI and come away with a number I can't use in the calculator. Knowing the subscription costs ₹2,000 tells me nothing about the number of requests or how long the replies are.

I added a [short explanation in the README](README.md#what-the-calculator-covers) for somebody in that situation. If they also pay for metered API calls, they can compare those charges separately. Otherwise they can try a sample and see the maths without assuming the same saving applies to their subscription.
