# HUANDENG Editorial Standard · 幻灯创作规范

**[Read the full standard / 阅读完整创作规范](plugins/huandeng/skills/huandeng-story/references/editorial-standard.md)**

Use this standard when planning, making or reviewing HUANDENG slides. Start with what the author wants the audience to understand. Choose and arrange the evidence to show that relationship, then inspect the rendered slide to see whether it actually communicates it.

做一页之前，先说清楚作者想让听众理解什么；制作时，让图、数据和文字把这层关系讲出来；验收时，看实际渲染出来的页面。

## Inside the standard

- [Authoring pipeline](plugins/huandeng/skills/huandeng-story/references/editorial-standard.md#unified-authoring-pipeline): what to do at each stage.
- [Hard rules](plugins/huandeng/skills/huandeng-story/references/editorial-standard.md#hard-rules), [advisory rules](plugins/huandeng/skills/huandeng-story/references/editorial-standard.md#advisory-rules) and [visual rules](plugins/huandeng/skills/huandeng-story/references/editorial-standard.md#visual-rules): which checks apply and what calls for editorial judgment.
- [Required agent output and honesty](plugins/huandeng/skills/huandeng-story/references/editorial-standard.md#required-agent-output-and-honesty): what an assistant should report after review.

## One source for people, plugins and the Editor

The linked guide is the human-readable edition shipped with the plugin. Assistants can also read it through the MCP resource `huandeng://guide/editorial`. To change a rule, edit the [canonical registry](packages/core/src/pptd/editorial-standard.json) and run `pnpm sync:editorial`; keep generated copies unchanged by hand.
