# HUANDENG v0.10 — Project, Main Slides and Presentation

For the full English walkthrough, see [the authoring workflow](WORKFLOW-V010.md). The interface defaults to English; the product terms in this guide refer to those same controls.

一个项目目录只有一份 Main Slides，保存全部规范页面与素材。一个项目可以有多个 Presentation Slides；每个演讲按照自己的顺序引用 Main Slides 中的章节或单页。Main Slides 承担研究记录和素材库的职责，Presentation Slides 面向具体听众组织演讲。

## 对象与所有权

| 对象 | 数量与归属 | 保存内容 |
| --- | --- | --- |
| Project | 一个目录对应一个项目 | 唯一项目 ID、页面身份、编排和 Story |
| Main Slides | 每项目唯一 | `.pptd` manifest 指向的规范 `.page` 页面及顺序 |
| Section / chapter | Main Slides 中的连续平级分组 | 稳定 ID、标题、起止 Slide ID、Section Story；兼容旧版 pageIds |
| Presentation Slides | 每项目零到多个 | 稳定 ID、标题、有序引用、Presentation Story、规划备注 |
| Presentation item | 归属于一个 Presentation | 对 Section 或单页的引用；单页可附带固定版本和演讲备注 |
| Page checkpoint | 归属于规范页面 | 作者明确保存的命名版本，用于预览、恢复或固定引用 |

Section 和 chapter 是同一层级的不同称呼，界面没有叠加三套 Part / Section / Chapter 层级。Main Slides 也不是 PowerPoint 的 Slide Master；页面模板、字体主题与素材库属于不同问题。

每张规范页面最多属于一个 Section，也可以暂时不属于任何 Section。v0.10 按 Main Slides 的连续范围组织 Section：界面选择 Start Position / End Position，内部保存稳定的起止 pageId。Section 顺序和成员顺序跟随 Main Slides，不会通过独立排序改写 manifest。旧版离散 pageIds 保留原有含义，只有明确点击 Set range 才转换。一个 Presentation 可以多次引用同一页面或同一 Section，每次出现有独立的 occurrenceId。

## 从完整资料组织一次演讲

1. 打开左侧 **Project**，在编排面板选择 **Main Slides**。可选的 Main Story 默认折叠，允许留空。
2. 点击 **New Section**，填写名称，选择 **Start Position** 和 **End Position**，点击 **Set range**。Section 展示范围及其中的 Slides，随后点击 **Save Project**。
3. 点击 **New Presentation**，填写名称。Presentation Story 可按需要展开。
4. 点击 **Add slides or Sections**。按标题、Slide ID 或 Position 搜索，查看缩略图，悬停或聚焦查看较大预览，点击追加。相同 Slide 可以添加多次，界面给出已添加反馈。
5. 用条目的上下箭头调整顺序，或移除某次引用。实际播放顺序展示展开后的页序，包含重复出现的 Slides。条目定位不会改变完整顺序。
6. 点击 **Save Project**，再在顶栏选中已保存的 Presentation 进行 **Present** 或 **Export**。保存当前集合的编排时，只要当前 Slide / occurrence 仍存在，就保留所在位置。

新的空 Presentation 可以保存，但放映或导出前需要先添加至少一个 Slide 或非空 Section。顶栏 Save slides / Ctrl+S 保存 Slide 内容，不能替代 Save Project。

另一个报告只需再创建一个 Presentation。修改共享的 Main Slide 后，所有 live 引用读取新内容。修改某个 Presentation 的顺序、Story 或演讲专用备注，只影响这个 Presentation。

顶栏选择器用于切换已保存的 Main / Presentation；项目面板的选择器还包括尚未保存的新演讲，并显示「未保存」。新演讲保存前可继续编辑或放弃草稿，不能把它误当成已经可以放映的集合。

### 动态章节与固定页序

Section 条目是动态引用：在两个边界之间插入 Slide 会进入该范围；在范围前插入 Slide 只改变显示的 Position。边界移动会改变范围，边界删除、反向或范围重叠会产生诊断。解析 Presentation 时读取最新成员。旧版明确 pageIds 不会在读取时自动迁移。

若一次报告需要固定页序或对某张页写独立讲稿，在对应 Section 条目点击 **拆为独立页面引用**。它会用该章节当前的页面顺序替换这个条目，生成多个单页引用。页面仍来自同一份 Main Slides；之后修改 Section 的组成不会改变这些单页条目。

### Live page 与 named version

默认的 **实时引用 · 跟随主页面更新** 使用当前规范页面。需要保留已经确认的设计时，先在该页的版本历史中显式保存命名版本，再在 Presentation 单页条目的 **页面版本** 选择它。**刷新页面版本** 可读取之后新增的命名版本。

固定页版本与固定页序是两件事。把 Section 转换成单页引用只固定当前页序；选择 named version 才固定该页的内容。Section 本身持续跟随当前章节成员，不能直接绑定某个页面版本。

命名版本通过项目内的 checkpoint 与归档资产保存，跟随项目目录移动。固定版本引用不会还原、改写或复制当前 Main Slide。版本解析会核对页面身份、命名版本身份、资产归档和画布尺寸；不存在、损坏或尺寸不兼容时阻止使用，不会退回当前页替代。

### 演讲专用备注

单页条目的 **本次引用使用独立演讲备注** 默认关闭，沿用页面备注。启用后可以为这一次出现记录不同讲稿，也可以明确留空。取消勾选则重新沿用页面备注。**演讲编排笔记** 是整场报告的准备说明，与逐页讲稿分开保存。

## 保存与冲突

顶栏历史按钮旁的 **保存项目历史检查点** 先写入当前待保存的正常页面编辑，再比较每张主幻灯片与它的最新命名版本。首次没有命名版本的页面建立基线；未变化的跳过。每张已记录的页面都在原先的 **History** 中出现，有同一个时间标签，可以逐页恢复或用于固定引用。单页手动命名不变；仅重排不会生成页面检查点。若某页因素材问题等无法记录，反馈列出失败项目，已记录的其他页可正常使用，再次点击会跳过它们。仍在预览或需要面板确认的独立草稿请先完成。

页面内容沿用已有原位保存和冲突保护。项目编排采用显式 **保存项目**：多个字段、章节与演讲变动合成一次 `project.replace` 事务，以最初读取的 metadata revision 作为前提。保存不会重写无关的 `.page` 文件。顶栏页面保存和 Ctrl+S 不会替代这一步。

如果外部 Agent 或另一个窗口先修改项目，旧草稿不会覆盖新数据。界面保留草稿并停用修改和保存控件；先保留需要合并的内容，再通过 **放弃草稿** 读取当前工程继续。切换 Main Slides / Presentation 会保留项目草稿。

只读项目可以浏览 Story 和已保存的演讲结构，不能创建、重排、删除或保存编排。未保存的项目草稿需要先保存或放弃，才能进行依赖项目结构的播放与导出。

## 编辑页面与剪辑台

**编辑页面**修改当前原稿、页内动画和讲稿；页面库与大纲可在同一侧栏切换。「剪辑台」使用顶部所选的主库或已存演讲作为页序，它不创建或替代演讲。两边用同一个历史入口。在剪辑台可以就地查看历史；可写项目里的实时引用也可以记录或恢复原稿。恢复会更新这张原稿及其所有实时引用，固定引用保持只读，直接显示所固定的版本。关闭历史后仍在原位置。剪辑台的轨道改动自动保存；「保存页面」留在编辑页面，项目检查点仍可从两边使用。

在剪辑台页序左侧点 **＋** 新建轨道。可以复用项目素材、导入本地素材、复制当前页的原生图层，或添加文字标签、页码、进度条。新轨道有不同的默认名，已有轨道名不变，仍可在图层设置里改名。点页缩略图翻页；拖上沿可调整轨道区高度，聚焦上沿也可按上下键。在页序选择轨道出现于全部页、连续范围或指定页。拖轨道两端改连续范围；选择「指定页」后，点轨道格增减显示的出现位置。章节过渡页默认不叠加全场轨道，可以明确加入。

点轨道打开图层设置。**共用**修改默认值，**此段**添加或修改图层在选定区间的调整，**此页**只改当前出现。调整区间不改变轨道出现在哪些页。没改的属性仍然继承；**恢复继承**撤销所选图层在当前范围的调整。重复引用按出现位置区分，固定版本在轨道下保持原样；「编辑原稿」回到源页，再进剪辑台回到原出现位置。

聚焦图层移动手柄或轨道端点时，可以连续按方向键。保存时用键盘或鼠标翻页，改动落盘后再切换。如果本页用了更具体的位置，实物仍在本页位置，标明范围的虚线框可直接移动当前编辑的位置；要改眼前位置，切到对应范围。选色确认后直接保存。移除最后一个子层时，按钮会写明「移除轨道」，完成后可以立即撤销这次移除。

从编辑页面或剪辑台放映、导出成品，默认包含当前页序的轨道。放映菜单和导出窗口可以选「仅原稿」：只去掉轨道，演讲页序、固定版本和逐次出现的备注照旧。编辑画布、CLI 和精确原稿预览仍显示原稿；可编辑项目 ZIP 始终保留完整轨道和素材。单页 PNG 的页码沿用完整页序。PNG／PDF 保留静态画面，PPTX 使用原生对象；MP4 仍遵循原有媒体限制。

## 删除与修复

- 删除 Presentation 只删除它的顺序、Story 和演讲专用备注，所有 Main Slides 保留。
- 从 Presentation 移除条目，只移除这次引用。
- 删除 Section 后，其页面仍在 Main Slides；引用该 Section 的 Presentation 显示缺失章节错误。可以恢复章节，或移除该条目并重新选择章节。
- 删除被引用的 Main Slide 后，相关引用保留并显示缺失页面错误。恢复同一页面身份后，引用自动恢复有效。
- 存在缺失引用的 Presentation 不能跳过这些内容继续播放或导出。其他没有问题的 Presentation 仍可正常使用。

## 页面 ID

界面用 **Slide ID** 表示稳定的可读身份，例如 `A7F3`；**Position** 表示当前集合中的顺序，重排时可以改变。旧 `S1`、`S2` 别名和内部 `shortCode` 字段继续兼容。项目内引用使用 UUID `pageId`，并可通过 Permanent ID 提示查看，因此标题、路径、顺序改变不会切断关系，不应为了简化显示批量重建页面身份。

同一页面可在一场演讲里出现多次，各次出现具有独立 `occurrenceId`。相同的实时引用共享视觉内容和动画，可以设置不同演讲备注。如果不同目录页需要高亮不同章节，当前应使用不同的 Main 页面；本版没有隐含的 occurrence 视觉覆盖或一键创建独立变体。

## 数据格式与集成

原有 `.pptd` manifest 和 `.page` 文件继续作为 Main Slides 的数据源。`.huandeng/project.json` 新增可选 `project` 字段：

```json
{
  "schemaVersion": 1,
  "mainStory": { "purpose": "完整研究问题", "audience": "研究团队", "takeaway": "主要证据链" },
  "sections": [
    {
      "id": "results",
      "title": "Results",
      "pageIds": ["existing-page-uuid"],
      "story": { "purpose": "说明主要结果", "audience": "", "takeaway": "" }
    }
  ],
  "presentations": [
    {
      "id": "conference",
      "title": "Conference talk",
      "story": { "purpose": "报告研究结果", "audience": "领域同行", "takeaway": "核心发现" },
      "items": [
        { "id": "results-block", "kind": "section", "sectionId": "results" },
        {
          "id": "closing",
          "kind": "page",
          "pageId": "existing-page-uuid",
          "notes": "结尾再次回到这张图"
        }
      ]
    }
  ]
}
```

示例中的 `existing-page-uuid` 必须替换成当前项目已有的 `pageId`。条目 ID 在同一 Presentation 内唯一；Section ID 和 Presentation ID 分别在各自集合内唯一。单页条目可增加 `versionId` 指定命名版本。旧工程缺少 `project` 字段时按空编排读取，不会在打开时自动创建演讲或改写页面。

以上示例保留旧版明确 pageIds。v0.10 新范围可增加 `range: { startPageId, endPageId }`，两者必须是已有 UUID；范围存在时按 Main 顺序解析，pageIds 是显式有效保存时刷新的兼容缓存。只读解析不写回缓存。

外部 Agent 应先读取当前快照，再通过 `POST /__pptd/transactions` 发送 `operations: [{ "op": "project.replace", "project": ... }]`，并携带当前 `expected.metadata`。不得只发局部 project 对象覆盖其他 Presentation 或 Section。校验使用 `validateProjectModel`，读取和展开使用 `readProjectModel`、`resolveProjectSections`、`resolvePresentation`、`assertPresentationReady`；内容快照使用 `presentationSnapshot` 解析当前页和固定版本。可扩展接口见 [EXTENSIONS.md](EXTENSIONS.md)。

相关实现位于 `packages/core/src/pptd/project-model.ts`、`presentation-snapshot.ts` 和 `packages/core/src/app/components/pptd/project-panel.tsx`，对应测试为 `project-model.test.ts`、`presentation-snapshot.test.ts`。回归覆盖旧工程、章节变化、重复页、固定版本与资产、缺失引用、CAS 冲突、持久化重开，以及删除后恢复同一规范页面。
