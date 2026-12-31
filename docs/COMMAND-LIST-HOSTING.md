# Share a command list

1. Open **Twitch Integration → Command list**. Choose **Refresh commands** after saving changes. Filter the list and tick the commands to share. **Select shown** includes everything in the current filter.
2. Choose **Discord** or **Twitch About panel** under **Destination**. For Discord choose **Command boxes** or **Markdown list** and a message size. For Twitch plan one panel per part.
3. Choose **Commands only** or add descriptions. Review optional **Bot reply examples** for private information. Manual entries document other commands without creating automations.
4. Choose **Update output** before making any final text edits. Review each part and use **Copy part 1**, then copy the remaining parts in order. If clipboard access fails, select and copy the text manually. Save your copy before reloading. Editing the list leaves your bot unchanged.

## Optional website

The app generates text locally. To put the list on a website, paste it into your own page and publish it separately. Never expose the deck's control URL. Refresh and republish your copy after changes.

The comparison below records hosting options reviewed in November 2026. Check current provider terms and limits before choosing one.

| Option | Setup | Updating the list | Trade-off |
| --- | --- | --- | --- |
| **Cloudflare Pages Direct Upload** | Create a free Pages project and drag in a website folder you prepared separately. | Upload the replacement folder. | Best fit for a generated, searchable command directory. No Git repository required. |
| **GitHub Pages** | Public repository, enable Pages. | Replace the exported page or use an explicit publishing workflow. | Free on GitHub Free for public repositories; everything committed there is public. |
| **Google Sites** | Browser editor, paste a table, publish. | Edit and republish. | Easiest visual editor; less control over a large searchable command list. |
| **Published Google Sheet/Doc** | Make a command table and publish it to the web. | Edit the published document. | Simple public link; spreadsheet/document appearance rather than a custom site. |
| **GitHub Gist** | Paste a Markdown command list and share its link. | Edit the gist. | Very little setup, no custom site layout. Secret gists are link-accessible, not private. |
| **Netlify Drop** | Drag your site folder into Drop. | Upload another export. | Free plan has credit limits; deployments and traffic consume the allowance. |
| **Twitch About panels** | Paste a short Markdown command list or link to the full directory. | Replace the panel text. | No separate hosting account. Best for a short list of common commands. |
| **Discord command channel/pinned post** | Paste a grouped text list into your existing server. | Edit the messages. | No website needed; viewers must be able to access that server/channel. |

Vercel Hobby is another static-site option, but its personal/non-commercial restriction makes it a less clear fit for a monetized creator channel. It is not the first recommendation here.

## Before posting

Check names, roles, aliases and cooldowns. Remove private URLs, account details and internal examples. Test any commands that depend on permissions or online status. See [how previews and message splitting work](architecture/share-command-lists.md).

## Official sources

- [Cloudflare Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) and [Free-plan limits](https://developers.cloudflare.com/pages/platform/limits/).
- [GitHub Pages availability](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages) and [creating Gists](https://docs.github.com/en/get-started/writing-on-github/editing-and-sharing-content-with-gists/creating-gists).
- [Google Sites publishing](https://support.google.com/sites/answer/6372880/publish-amp-share-your-site) and [publishing Google documents](https://support.google.com/docs/answer/183965).
- [Netlify Drop](https://app.netlify.com/drop) and [credit-based plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/).
- [Twitch information panels](https://help.twitch.tv/s/article/how-to-edit-info-panels).
- [Vercel Hobby restrictions](https://vercel.com/docs/plans/hobby).
