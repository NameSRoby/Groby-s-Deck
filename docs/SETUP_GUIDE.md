# Setup guide architecture

## Entry and exit

A fresh installer records a pending welcome in the installation's runtime. Upgrades leave progress alone. The local dashboard opens a modal welcome for a pending first launch. Continue opens a goal chooser. Skip and Escape open a confirmation with a route back through the cogwheel. Review setup also works on installations with existing history.

## Planning and navigation

The setup service owns goal ordering, deduplication, revisions, historical completion and current readiness. The browser expands missing prerequisites into actionable package steps and retains the current step while asynchronous status arrives. Back and Next navigate independently from completion. Only a deliberate user action skips a step. Changing goals preserves completed work.

Song requests include Twitch Integration and Song Request. Route missing or inactive packages to their install or enable controls. Guide users through broadcaster permissions, player choice and setup, Built-in features, moderation review, then playback. Chat uses the command test. Channel Points and Existing reward use the redemption test. Method readiness comes from saved state. Never start a player, authorize an account, post chat or create a reward on navigation. Users confirm the listening test.

Before spending points, open **Player → Playback**, select **Start** when prompted and use **Add song**. For Combined with Spotify as main and SoundCloud enabled, try a plain search, then `sc artist title`. **Setup → Edit services** changes the lineup. **Clear upcoming** keeps the current Combined request. **Force clear** ends the session and releases stuck requests. Check the desktop player for previously delivered songs before restarting.

**Normalize songs** is optional. Start at −14 LUFS and listen to a few tracks. Move the slider to take over, then choose **Save song volume** only for a permanent exception. For lighting, use **Lights → Music-to-Light → Try a sample** to compare looks without controlling fixtures. Choose the source and local lights separately, calibrate and use Preview before starting live output.

## Focus and recovery

Guide the user through the actual workspace, page and task tabs, in order. Skip tabs that are already selected. Follow the saved menu layout, including More, and leave the layout unchanged. Only direct shortcuts outside the walkthrough open pages automatically. On narrow screens the More menu fits above the guide footer.

The dashboard dims unrelated regions and keeps the current controls and guide accessible. Feature pages live in sandboxed frames. Forward only known setup targets through the existing relay. Each frame identifies its controls locally. Release focus when leaving a step. If a target is missing or slow, keep the guide controls usable and offer retry. Never pass account data, arbitrary selectors or secrets through the guide.

## Verification

Exercise first launch, cancelled skip, confirmed skip, review, deduplicated goals, missing packages, delayed navigation, completed-step review, expired connections, saved progress, keyboard navigation and narrow layouts. Use isolated runtime fixtures and simulated integrations.

## Guided controls

Review Twitch access before opening device login. For song requests, show Channel Points, chat reading, chat replies, moderator and VIP roles, and any additional checked groups. The operator decides what to grant. Check the granted groups again when reviewing song moderation. The local permission table governs skip, removal and other command access across players. It cannot grant Twitch authorization.

Keep navigation at the bottom. Show full page releases focus until the next step or Refocus step. Prompts follow actual controls, with a choice of targets when several are valid. The sandbox sends only a bounded vertical position to help the dashboard scroll the current control above the guide. Never forward field values or login codes.

## Check a draft before going live

- In **Build a button deck**, open **Test** and simulate each configured gesture. An empty gesture needs an action. Return to **Actions** to fix it. Loading a button under **Recipes** opens a new draft with a way back to the previous one.
- In **Run Twitch automations**, use **Test flow** on the draft. Check **Run simulation** with a matching scenario and a fallback. Only enable the saved flow when ready for real events. A real Channel Points redemption spends points.
- In **Show an overlay**, use **Test widgets** for sample events. Game boards have their own test controls. End the test before saving. In the separate Song Request designer, use **Test track** to check titles, timing and queue size.

## After setup

Offer up to three related walkthroughs based on completed goals and available packages. Opening one leaves saved setup history intact. Transfer prompts follow the existing wizard and leave reading, matching and writing to the user. The now-playing tutorial uses the current overlay, so the first prompt reminds users to save previous work before choosing a preset. Twilight is the default for new profiles. Select all is an explicit choice for full Twitch access. The guide never checks permissions on the user's behalf.
