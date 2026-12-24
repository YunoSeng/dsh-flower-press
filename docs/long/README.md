# 逐轮数据和模型写出的 SQL

[长任务报告](../long-task.md) · [复现实验](../reproduce.md) · [返回首页](../../README.md)

| 文件 | 内容 |
| --- | --- |
| [off.json](off.json) | 只用 DSH 的 14 次主模型调用 |
| [local.json](local.json) | 勿忘我默认模式 |
| [balanced.json](balanced.json) | 平衡模式，本地检索 |
| [balanced-jev.json](balanced-jev.json) | 平衡模式，额外启用 Jev |
| [receipt.json](receipt.json) | 独立补测。整段摘要并重载后，主模型自行调用回读工具 |
| [final.sql](final.sql) | 平衡模式最后一次提交的原始 SQL，四组的最终分类结果一致 |

## 在文件里查什么？

- `stats` 每行对应一次实际模型调用。输入和输出是服务返回的用量，`measured` 是本地估算。最后两次分别为交接摘要和最终查询。
- `steps` 列出文件进入后和上下文有变化的步骤。依次记录处理前、DSH 压力检查后、插件处理后的本地估算。没有变化的用户追问步骤可能不出现。一次记录可包含多项修改。
- `hostCuts` 是宿主裁剪数。`flowerChanges` 同时包括折叠和补回原文，不能当成压缩次数。
- `checks` 记录九次抽查。`lookups` 记录重开后追问时，原始行在处理前后是否可见。版本号和分类都为真才算答对。
- `manual` 记录最后一次显式完整摘要前后的估算。`sql` 记录各次查询、错误行数和结果摘要值。可以在本机重新执行 SQL 进行独立核对。
- `judgments` 是额外的判断请求。`pagedAfterSummary` 是脚本按已知编号验证成功的份数。单独的 `receipt.json` 才记录由模型选择的实际工具调用。

数据不包含认证头、接口地址、原始会话文件或个人工作区内容。
