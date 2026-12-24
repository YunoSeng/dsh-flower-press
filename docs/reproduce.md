# 重现 200K 长任务

[返回首页](../README.md) · [实验报告](long-task.md) · [逐轮数据](long/README.md)

## 只核对已发布的结果

下面的核对不调用收费模型。普通用户可以直接看[长任务报告](long-task.md)。

1. 在项目根目录执行 `npm ci`，然后运行 `npm run build` 和 `npm test`。单元测试不需要启动 DSH，覆盖设置、示例日志、请求上限和已发布数据的基本完整性。
2. 准备 Node.js 24.18、Python 3.13 和 Python 包 `tokenizers`。这次实测使用 0.23.0-rc0。Node 需提供 `node:sqlite` 的 `DatabaseSync.setAuthorizer`。
3. 下载 [MDN BCD 8.1.14 发布包](https://registry.npmjs.org/@mdn/browser-compat-data/-/browser-compat-data-8.1.14.tgz)，取其中的 `package/data.json`。数据来源为 [MDN](https://github.com/mdn/browser-compat-data)，许可 CC0-1.0。另取 [DeepSeek V4.1 Flash 1214 的 tokenizer.json](https://huggingface.co/deepseek-ai/DeepSeek-V4.1-Flash-1214/resolve/main/tokenizer.json)。脚本校验两个文件的 SHA-256，不加载远程模型代码。
4. 在 PowerShell 中设置路径，按实际文件位置修改。

```powershell
$env:FP_BCD = 'D:\bench\package\data.json'
$env:FP_TOKENIZER = 'D:\bench\tokenizer.json'
npm run verify:long
```

核对程序会重新计算九份文件的 234,516 个 Token，执行 16 条已记录的查询，复核各次错误数和结果摘要值，并从已提交数据汇总答题和调用量。追问布尔值来自真实运行时的自动判分，离线核对不会再次请求模型。

## 再跑一次完整任务

需要 DSH 0.3.0-rc.5 的可被 Node 导入的运行模块。设置 `FP_DSH_MODULES` 指向包含 `@deepseek-ai` 的 node_modules 目录。实测使用本机桌面版安装包中的模块副本，仓库不分发 DSH 文件。先运行 `npm run test:host` 检查挂载，再运行 `npm run bench:long -- --dry` 预演。预演只用于验证脚本流程，输出文件名前缀为 `dry-`，不得当成模型结果。

**下一步会产生付费请求。** 通过本地环境设置 `FP_MAIN_URL` 和 `FP_MAIN_KEY`，主模型固定为 `deepseek-v4.1-flash-1214`。主接口需支持 Chat Completions、JSON 输出和非思考模式。可选判断接口使用 `FP_JEV_URL`、`FP_JEV_KEY` 和 `FP_JEV_MODEL`，本次取 `jev-latest`。基址包含版本路径。不要将密钥提交到版本库。

```powershell
$env:FP_ENABLE_JEV = '0'
$env:FP_LONG_MODE = 'off'
npm run bench:long
$env:FP_LONG_MODE = 'local'
npm run bench:long
$env:FP_LONG_MODE = 'balanced'
npm run bench:long
$env:FP_ENABLE_JEV = '1'
npm run bench:long
npm run bench:receipt
npm run verify:long -- .reports
```

每种模式的文件写入被 Git 忽略的 `.reports`，同名文件会覆盖。四组共 56 次主请求，本次运行共约 370 万主模型输入 Token。编号补测另计，模型可能自行请求最多 6 次回读，且最多执行 5 轮模型请求。每次只跑一组也可以。脚本只把本地生成的公开数据和任务提示发给服务。不要把工作区文件换成待处理数据。

## 任务规则

[数据处理](../scripts/long/data.mjs)只接受未移除、无前缀、没有开关、不依赖其他名称、非部分实现且版本号明确的支持记录。取最早符合条件的版本。用主版本号乘 1000 再加次版本号表示版本，例如 17.4 记为 17004。未知值为 SQL NULL。这是本任务的简化筛选规则，不能替代完整浏览器支持判断。

按下面的顺序分类，第一条命中就停止。

| 条件 | 输出 |
| --- | --- |
| 已弃用，或不在标准轨道上 | `omit` |
| 实验性，或任意浏览器版本未知 | `review` |
| 任一最低版本高于目标 | `upgrade` |
| 其余 | `ship` |

[主脚本](../scripts/long/run.mjs)每次把一批记录作为带有调用编号的只读工具结果加入 DSH 会话。每批抽查固定索引 440 的一行。模型提交 SQL 时使用只读内存库，查询受长度、语法和 SQLite 授权器限制。只允许对 features 表执行单次查询。每次对照同一份全表，Safari 目标在第 5 批由 17002 提高到 18000。

## 窗口与宿主设置

- 在 DSH BasicCompactionEngine 的模型信息里配置 `contextWindow=200000`、压力比例 0.8、预留 16000、保留末尾 32000、单次输出上限 2048。每步先运行宿主压力检查，再触发插件的 pre-step 处理。计数使用固定分词表和消息封装余量，替代桌面默认估算值。
- [请求保护](../scripts/long/window.mjs)在发送前对序列化消息和工具声明计数，给输出预留 2048，再留 2048 格式余量。服务返回后核对实际输入和输出预算。计数与服务端聊天模板可能不同。200K 由实验客户端执行，没有修改远程模型本身的窗口限制。
- 使用宿主的会话、原生工具裁剪、摘要指令、替换事件、工具注册和回放模块。脚本提供固定路由、内存状态、实际 HTTP 模型适配和工具消息，省略 GUI、持久化服务和自主文件选择。最后主动调用 `compactNow`，检查模型能否根据摘要再交付一次 SQL。
- [补测脚本](../scripts/long/receipt.mjs)构造另一个隔离会话，读取九批同源数据。请求短交接摘要，验证摘要后的可见消息没有目标字段和工具结果，再给出第一份的回执号和问题。只有对应的只读回读工具对模型开放。

执行期间网关版本、模型行为和缓存情况可能变化。请以自己的逐轮数据为准。
