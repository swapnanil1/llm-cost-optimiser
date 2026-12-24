# What I learnt building this

## 1. The hardest bug

One result actually said "costs $-160/mo more". I think what made this one confusing was that it showed up when the calculator was recommending an upgrade. I'd assumed an upgrade would cost more. Turns out I'd made the same assumption in the code that explained the result.

My first question was whether the engine was subtracting the two bills in the wrong order. The test that helped narrow it down used a really long prompt on Claude Haiku. Once the extra charge for that prompt kicked in, the bill came to $16,000 a month. DeepSeek V4 Pro met the higher quality requirement and came to $15,840 at the rates I was using.

So the $160 saving was right. The problem was the word "more". I kept the sign in the calculation and used it to decide whether to say more, less or the same. I also checked the cards at the top of the report for the same mistake. The regression test checks both the $160 and the sentence someone would actually read.

## 2. Something I changed my mind about

At one point I wanted to add a settings tab where you could change the API key and switch providers. My OpenAI account had run out of credits and I wanted a way to keep the app working.

I use a combination of local and hosted models myself, so switching between them is something I'm quite used to. Then I thought about what I was asking someone else to do. Say you're here because your support bot got expensive last month. Why should you have to pick a model just to fill in a form?

I ended up keeping that decision on the server. It tries Gemini first and can switch to OpenAI if the first call fails. Each attempt has to fit within the same daily spending limit. That does mean a failed call can use up some of the allowance.

The bit I'm glad I kept is the option to load a sample without AI. I actually needed it while checking the deployed app. The request failed and I could still get all the way to a report.

## 3. How the prompt changed

"Claude Sonnet 5.5" seems like a fairly straightforward thing to put in a form. The [notes from my first version](PROMPTS.md) include two variations the model gave back, "Sonnet 5.5" and "claude-sonnet". I knew what the first one meant. With the second one I'd have to guess which version the person was paying for. Neither matched the ID in the calculator.

I started passing the actual model IDs from the price list into the prompt. I also check the ID when the response comes back. If somebody mentions a model I don't cover, I ask the LLM to suggest the closest one and flag that substitution for review.

The other thing I kept coming back to was how much of the response I was spending on explaining what the model had guessed. Originally every single field had its own value and a true or false flag. Now I ask for the values and one list of field names it had to estimate. I still get to highlight those fields individually. The system prompt went from 2,958 to 1,521 bytes. I'd like to compare the two versions on the same set of descriptions to see what happens to accuracy.

## 4. How I used AI

I have an RX 9070 at home and I run Qwen4 35B on it. I used the free version of the OpenCode CLI for planning and breaking up the work, and my local model for writing and editing code. I also used Codex for implementation, debugging, tests, code review and help writing the documentation, including this retrospective.

One issue I kept running into with my local model was how much time it spent thinking about a fairly small change. It would work out which file to edit, read the same files again and go over the decision all over again. A few times I had to move to a fresh session. I ended up limiting its thinking budget to 4,096 tokens and keeping short notes on what had changed, what had passed and where to pick up from.

I was particularly careful about claims that something was working. For example, the automated tests passed for both providers and I still got a 502 trying the support sample on the live site. The tests used simulated responses. Checking it myself showed me what a visitor could actually run into.

## 5. How I'd rate myself

- **Discipline, 8/10.** I managed to put in about three hours each evening for five days, although I'd have saved myself a fair bit of time if I'd written this log as I went along.
- **Code quality, 8/10.** I'm happy the preview and the saved report use the same calculation, but I'd like better error reporting so I can tell why an occasional extraction fails without logging someone's description.
- **Design sense, 7/10.** Adding the three samples made it easier to get started, and I think showing one actual bill on the home page would help people decide whether it's worth trying.
- **Problem-solving, 8/10.** Sharing reports took some figuring out because I wanted the link to show the same numbers a month later, even if I'd changed the prices in the meantime.
- **Product thinking, 7/10.** I started with how I save tokens myself and only really appreciated the sales problem when I saw that just $12 of the sample's $2,512 saving came from Meterline's commitment.
