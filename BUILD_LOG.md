# Build log

I put this together from my commits and working notes. The hours are estimates. I generally worked in the evenings, around 7 to 10.

## Day 1 — 2026-12-18

**Hours worked:** 0

**Shipped today:** Nothing. I got the brief but couldn't start that day.

**Learned:** No work on the project that evening.

**Stuck on:** Finding time to get started.

**Tomorrow:** Set up the app and get one bill working on paper and in code.

## Day 2 — 2026-12-19

**Hours worked:** 3

**Shipped today:** I set up Next.js and TypeScript, added the prices and got from a workload to a savings estimate. The form remembers what you enter. I also added the first version of AI intake and wrote down the prompt. See `809a887`, `cb4ba0d` and `70876cd`.

**Learned:** If I've already switched models, I have to use the new model's rates when I work out how much caching saves.

**Stuck on:** It was hard to follow the calculation by reading the file from the top. I moved things around so the steps appear in the order they're applied (`880fb4b`).

**Tomorrow:** Get the tests running on GitHub and show a few alternatives for each model.

## Day 3 — 2026-12-20

**Hours worked:** 3

**Shipped today:** I added CI, documented the tests and got three model options showing up side by side. The first version of signups kept everything in memory (`51a1267`, `9557e0b`, `856691b`).

**Learned:** Two arrays can hold exactly the same values and React can still see a different snapshot on every call. I fixed that by keeping one copy of the initial workload for the server render (`3a10dde`).

**Stuck on:** The test server was having trouble resolving the host. Using the IPv4 loopback address fixed it (`64d086e`).

**Tomorrow:** Figure out how to give somebody a report link without sharing their email address.

## Day 4 — 2026-12-21

**Hours worked:** 3

**Shipped today:** I got the preview and saved report using the same calculation, added Supabase and made the public report page and its social preview. I also set a minimum quality level for multi-step agents (`ccf8905`, `bfbe901`, `2833ffb`).

**Learned:** Saving just the input would mean yesterday's link could show a different bill after a price update. I saved the calculated report with its pricing version.

**Stuck on:** An old workload in the browser could break the preview. I added checks so the user can recover the parts that still make sense (`adc5b9c`).

**Tomorrow:** Send a report by email and work out what should happen if the request times out.

## Day 5 — 2026-12-22

**Hours worked:** 3

**Shipped today:** I corrected some cache and long prompt prices, made the extracted fields editable before calculation, and added shared usage limits and email delivery tracking (`7fab7a5`, `2a582e2`, `092ee33`, `e271ce7`).

**Learned:** Getting a receipt from the email provider tells me it accepted the request. I still have to check the inbox.

**Stuck on:** If a send times out, how do I know whether it's safe to try again? I used the same delivery key for a retry and stored the status against the lead and report.

**Tomorrow:** Check the deployed version and make it easier to try without having a bill handy.

## Day 6 — 2026-12-23

**Hours worked:** 3

**Shipped today:** I added the three sample workloads and automatic provider switching (`1690497`). I also checked the live editor, captured the screenshots and demo, and worked on the write-up. I received the test email and added a way for visitors to share a link from their own email app.

**Learned:** The example saves $2,512 a month on paper. Only $12 of that comes from the commitment. I'd want to know how much traffic a team has left before asking them to commit to anything.

**Stuck on:** Sometimes the support sample worked on the live site and sometimes it failed. I checked that I could still load the numbers manually and get the same report.

**Tomorrow:** Finish writing up the conversations and go through the public links and submission requirements.
