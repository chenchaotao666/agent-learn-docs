# MML 处理逻辑与数据流分析

> 本文用一条具体的用户查询，完整说明 `config` 域任务从意图参数进入 MML 模块后，如何完成命令匹配、参数生成、命令下发和结果总结。 核心结论：**MML 的语义决策交给 LLM，命令知识、参数约束、依赖关系来自本地语料构建的数据库索引，命令下发走外部 MML 采集服务。**

## 一、定位与入口

意图分解只负责产出结构化意图，不负责执行：·

```json
{
  "objectType": "config",
  "object": "1号电路状态",
  "resourceType": "AGCF",
  "resourceNames": ["AGCF01"],
  "subQuestion": "查询AGCF01网元ACU模块1000下BRA用户的1号电路状态，起始电路号1"
}

```

真正的 MML 处理在 `domain/mml` 内完成，入口链路：

```text
IntentConsumerImpl.dispatchQueryByTaskType()
  └─ objectType == "config"
       └─ executeNl2MmlQuery()
            └─ MMLService.executeQuery()
                 └─ doExecuteQuery()

```

对应代码：

- [IntentConsumerImpl.dispatchQueryByTaskType()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/task/impl/IntentConsumerImpl.java#L300-L318 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/task/impl/IntentConsumerImpl.java#L300-L318")
- [MMLService.doExecuteQuery()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L162-L225 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L162-L225")

## 二、整体架构

```text
MMLService（主控）
  ├─ LLMDrivenMatcher        命令匹配（LLM 判断 + RAG + rerank）
  ├─ AgentOrchestrator       执行计划编排
  │    ├─ KnowledgeRetriever 从 DB 取命令知识
  │    └─ MMLAgent           参数生成 + 参数校验 + 调用执行器
  │         └─ MMLCommandExecutor  构建命令 + 下发 + 解析
  │              └─ MMLUtil          HTTP 调 MML 采集服务
  └─ MMLIndexBuilder         启动时把 etc/mml 语料构建成 DB 索引

```

对应代码：

- [MMLService](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java")
- [LLMDrivenMatcher](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java")
- [AgentOrchestrator](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/AgentOrchestrator.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/AgentOrchestrator.java")
- [MMLAgent](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java")
- [MMLCommandExecutor](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLCommandExecutor.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLCommandExecutor.java")
- [MMLUtil](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/send/MMLUtil.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/send/MMLUtil.java")
- [MMLIndexBuilder](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/data/MMLIndexBuilder.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/data/MMLIndexBuilder.java")

## 三、用一条用户数据走完整条链路

### 3.1 用户输入

```text
查询AGCF01网元ACU模块1000下BRA用户的1号电路状态，起始电路号1

```

意图分解产出：

```json
{
  "objectType": "config",
  "object": "1号电路状态",
  "resourceType": "AGCF",
  "resourceNames": ["AGCF01"],
  "subQuestion": "查询AGCF01网元ACU模块1000下BRA用户的1号电路状态，起始电路号1"
}

```

### 3.2 入口参数提取

`MMLService.doExecuteQuery()` 从意图中取：

```java
neName      = "AGCF01"
inputNeType = "AGCF"
queryMap.put("original_query", query);

```

对应代码：[MMLService.java:162-171](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L162-L171 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L162-L171")

### 3.3 网元解析

因为 `neName` 非空，调用 UDMC：

```java
VnfInfoBeanUDMC neInfo = NeInfoUtil.queryNeInfoUDMC("AGCF01");

```

返回示例：

```json
{
  "name": "AGCF01",
  "type": "AGCF",
  "nrmNeType": "AGCF",
  "typeId": "<AGCF typeId>",
  "vnfVersion": "V500R026C10",
  "vnfDn": "NE=AGCF01,..."
}

```

随后构建命令过滤条件：

```java
CommandFilter {
  productType    = "AGCF",          // 由 NeTypeList.json 的 typeId 映射
  productVersion = "V500R026C10",
  neType         = "AGCF"
}

```

对应代码：[MMLService.java:181-192](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L181-L192 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L181-L192")、[MMLService.java:401-407](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L401-L407 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L401-L407")

### 3.4 Phase 1：命令匹配

`LLMDrivenMatcher.match()` 分两条路：

```text
LLM 判断是否直接命令查询
  ├─ isDirect=true  → 直接用 LLM 给出的 mmlCmd 查库
  └─ isDirect=false → 双 RAG 检索

```

本例用户没有直接给 MML 命令，LLM 返回：

```json
{"isDirect": false, "mmlCmd": ""}

```

进入双 RAG：

```text
第一次：query = "查询AGCF01网元ACU模块1000下BRA用户的1号电路状态，起始电路号1"
         knowledgeBase = chatbi_mml_knowledge
         search = text(topK=30) + vector(topK=30)
         rrf = 关闭

第二次：query = intent = "1号电路状态"
         rrf = 开启

```

RAG 返回标题（命令名）：

```json
["DSP AGCFCCN", "LST AGCFCCN", "DSP AGCFCIRCUIT"]

```

合并去重后，按 `productType=AGCF`、`productVersion=V500R026C10` 过滤 DB，得到候选：

```json
[
  {
    "commandName": "DSP AGCFCCN",
    "commandDescription": "查询1号电路状态",
    "commandFunction": "该命令用于请求系统显示指定的1号电路的运行状态。",
    "productVersion": "V500R026C10",
    "isRisk": "no",
    "mustConfirm": ""
  }
]

```

如果候选大于 1，调用 LLM rerank，输出 `ranked_indices` 和 `scores`。本例 top1 分数为 96，大于阈值 90，继续执行。

对应代码：

- [LLMDrivenMatcher.match()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L101-L155 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L101-L155")
- [judgeDirectQuery()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L299-L332 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L299-L332")
- [getKnowledgeSearchRequest()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L244-L279 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L244-L279")
- [rerankCoreCommands()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L334-L388 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L334-L388")

#### 3.4.1 双路 RAG 详解

“双路 RAG”是指对**同一个知识库 `chatbi_mml_knowledge` 发起两次检索**，再把两次结果合并去重。

核心代码：[LLMDrivenMatcher.match()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L118-L138 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L118-L138")

```java
// 第一次：原始问题
KnowledgeSearchResponse queryResp = FileSearchRetrieverUtil.retriever(
    getKnowledgeSearchRequest(query, filter, false), Consts.CHATBI_MML_KNOWLEDGE_INDEX);

// 第二次：意图对象
KnowledgeSearchResponse intentResp = FileSearchRetrieverUtil.retriever(
    getKnowledgeSearchRequest(intentText, filter, true), Consts.CHATBI_MML_KNOWLEDGE_INDEX);

// 合并去重
collectCmdNames(queryResp, cmdNames, fieldSummaryByCmd);
collectCmdNames(intentResp, cmdNames, fieldSummaryByCmd);

```

两路的差异：

| 路   | 检索词                       | 是否启用 RRF | 目的                           |
| :-- | :------------------------ | :------- | :--------------------------- |
| 第一路 | 原始问题全文                    | 否        | 利用完整上下文和字段词，命中知识包里的参数表、输出字段表 |
| 第二路 | 意图对象 `intent.getObject()` | 是        | 用短关键词做语义召回，兜底“对象类”问题         |

以本例说明：

```text
第一路 query = "查询AGCF01网元ACU模块1000下BRA用户的1号电路状态，起始电路号1"
第二路 query = "1号电路状态"   // intent.object

```

第一路能命中 `DSP AGCFCCN`，因为知识正文里包含：

```text
command_description = 查询1号电路状态
parameters          = ACU模块号、电路类型、起始电路号、结束电路号

```

第二路用短词 `1号电路状态` 做语义召回，可能召回：

```text
DSP AGCFCCN
LST AGCFCCN
DSP AGCFCIRCUIT

```

**RRF（Reciprocal Rank Fusion，倒数排名融合）**

请求里配置了两种检索策略：

```java
searchStrategies = [text(topK=30), vector(topK=30)]

```

- 不启用 RRF：文本检索和向量检索各自返回结果，由检索服务按默认方式合并。
- 启用 RRF：用排名而不是原始分数做融合，公式近似：

```text
score(doc) = Σ 1 / (k + rank_i(doc))

```

好处是不需要把文本分数和向量分数归一化，只看各自排名，避免两路分数量纲不一致。

代码里第二路设置：

```java
if (useRrf) {
    RankingOption rankingOption = new RankingOption();
    rankingOption.setRanker("rrf");
    request.setRankingOptions(rankingOption);
}

```

对应 [getKnowledgeSearchRequest()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L244-L279 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L244-L279")。

**合并去重规则**

`collectCmdNames()`：

- 取每条知识命中的 `properties.title` 作为命令名；
- 如果 `cmdNames` 里还没有该命令名，就追加；
- 保留第一次出现的顺序，天然去重；
- 同时把知识正文压成单行，存到 `fieldSummaryByCmd`，供后续 rerank 使用。

对应 [collectCmdNames()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L218-L242 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L218-L242")。

最终得到：

```json
["DSP AGCFCCN", "LST AGCFCCN", "DSP AGCFCIRCUIT"]

```

**合并之后的处理**

RAG 只负责“召回候选命令名”，后面还有两层过滤：

```text
RAG 召回命令名
  → DB 按 productType / productVersion / node 过滤
  → 得到 CommandMatch 列表
  → 候选 > 1 时 LLM rerank 打分
  → top1 < 90 返回候选澄清，>= 90 进入执行

```

对应 [filterKnowledge()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L157-L206 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L157-L206") 和 [rerankCoreCommands()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L334-L388 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L334-L388")。

**一句话总结**

```text
双路 RAG =
  用“完整问题”做一次全文/语义召回（保上下文）
  + 用“意图短词”做一次 RRF 融合召回（保语义）
  + 两次结果按命令名合并去重
  + 再交给 DB 过滤和 LLM rerank 做最终选择

```

这样做的原因是：单一检索词很难同时兼顾“字段级精确匹配”和“短词语义泛化”，双路合并能提高命令召回率，同时把最终选择权交给 rerank。

### 3.5 高危命令确认

`DSP AGCFCCN` 的 `isRisk=no`，跳过二次确认。

如果 `isRisk=yes` 且 `mustConfirm` 非空，则：

| 场景                                     | 行为                                                         |
| :------------------------------------- | :--------------------------------------------------------- |
| `MateParamIntention.reConfirmation` 有值 | 代码直接判断「取消/cancel/no/否」→ 拒绝，否则确认                            |
| 字段为空（第一轮）                              | 返回高危确认追问                                                   |
| 无字段但有补充信息                              | LLM `MML_Risk_Confirm` 判断 confirmed / rejected / not_found |

对应代码：[MMLService.reConfirmation()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L241-L298 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L241-L298")

### 3.6 Phase 2：生成执行计划

`ExecutionGraphBuilder.buildFromMatches()` 生成：

```json
{
  "planId": "<taskId>",
  "query": {
    "original_query": "查询AGCF01网元ACU模块1000下BRA用户的1号电路状态，起始电路号1"
  },
  "neInfos": [
    {
      "name": "AGCF01",
      "type": "AGCF",
      "vnfVersion": "V500R026C10",
      "vnfDn": "NE=AGCF01,..."
    }
  ],
  "nodes": {
    "DSP AGCFCCN": {
      "commandName": "DSP AGCFCCN",
      "dependencies": [],
      "dependents": []
    }
  },
  "executionOrder": ["DSP AGCFCCN"]
}

```

`DSP AGCFCCN` 没有依赖命令，所以执行顺序只有一个节点。如果命令有 `dependencyJson`，会递归展开依赖命令并按顺序执行。

对应代码：[LLMDrivenMatcher.generateExecutionPlan()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L465-L474 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L465-L474")

### 3.7 Phase 3：加载命令知识

`KnowledgeRetriever.fetchAsync("DSP AGCFCCN", filter)` 从 DB 组装：

```json
{
  "commandName": "DSP AGCFCCN",
  "description": "查询1号电路状态",
  "function": "该命令用于请求系统显示指定的1号电路的运行状态。",
  "neType": "AGCF",
  "parameters": [
    {
      "id": "MN",
      "name": "ACU模块号",
      "type": "Int",
      "range": "{\"取值范围\":\"数值范围：允许长度为 [1000 ~ 1119]\"}",
      "description": {
        "可选必选说明": "必选参数",
        "参数含义": "用于请求系统显示哪个ACU模块下的1号电路的运行状态。"
      }
    },
    {
      "id": "CM",
      "name": "电路类型",
      "type": "String",
      "range": "{\"取值\":\"BRA/PRA\"}",
      "description": {
        "可选必选说明": "必选参数",
        "参数含义": "用于请求系统是显示BRA或PRA用户的1号电路运行状态。"
      }
    },
    {
      "id": "SC",
      "name": "起始电路号",
      "type": "Int",
      "range": "{\"取值范围\":\"数值范围：允许长度为 [0 ~ 199999]\"}",
      "description": {
        "可选必选说明": "必选参数"
      }
    },
    {
      "id": "EC",
      "name": "结束电路号",
      "type": "Int",
      "description": {
        "可选必选说明": "可选参数"
      }
    }
  ]
}

```

对应代码：[KnowledgeRetriever.fetchAsync()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/KnowledgeRetriever.java#L53-L97 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/KnowledgeRetriever.java#L53-L97")

### 3.8 参数生成

`MMLAgent.generateParams()` 组装 Prompt：

```text
command_name          = DSP AGCFCCN
knowledge_description = 查询1号电路状态
knowledge_function    = 该命令用于请求系统显示指定的1号电路的运行状态。
param_schema_text     = MN (ACU模块号): 类型=Int, 范围=... , 必选参数
                        CM (电路类型): 类型=String, 范围=BRA/PRA, 必选参数
                        SC (起始电路号): 类型=Int, 范围=0~199999, 必选参数
                        EC (结束电路号): 类型=Int, 可选参数
original_query        = 查询AGCF01网元ACU模块1000下BRA用户的1号电路状态，起始电路号1
upstream_params_str   = {}
note                  = 当前按网元 AGCF01 查询

```

LLM 返回：

```json
[
  {
    "MN": "1000",
    "CM": "BRA",
    "SC": "1"
  }
]

```

代码随后做参数校验：

1. 未知参数丢弃；
2. 键名统一大写；
3. 必选参数 `MN/CM/SC` 都存在，校验通过；
4. `EC` 是可选参数，不追问。

对应代码：

- [MMLAgent.generateParams()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java#L283-L302 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java#L283-L302")
- [MMLAgent.checkMandatoryParams()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java#L168-L213 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java#L168-L213")

### 3.9 命令构建

`MMLCommandExecutor.buildMmlCommand()` 生成：

```text
DSP AGCFCCN:MN=1000,CM="BRA",SC=1;

```

规则：

| 参数类型               | 处理                 |
| :----------------- | :----------------- |
| `Int`              | 原样输出               |
| `String`           | 自动加双引号             |
| `field` + List/Map | 位域格式 `A-1&B-0&C-1` |
| `Date`             | `:`、空格、`/` 替换为 `&` |

对应代码：[MMLCommandExecutor.buildMmlCommand()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLCommandExecutor.java#L165-L207 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLCommandExecutor.java#L165-L207")

### 3.10 命令下发

`MMLUtil.sendMML()` 组装请求：

```json
{
  "projectId": "<uuid>",
  "taskId": "20257101000001",
  "neFdns": [
    {
      "neFdn": "NE=AGCF01,...",
      "neName": "AGCF01",
      "command": "DSP AGCFCCN:MN=1000,CM=\"BRA\",SC=1;",
      "timeOut": 30000,
      "timeliness": 300000
    }
  ]
}

```

POST 到：

```text
/rest/cmc/ccnfmacollectservice/v1/mmlcollectservice/mmlBatchSync

```

对应代码：

- [MMLUtil.sendMML()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/send/MMLUtil.java#L72-L75 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/send/MMLUtil.java#L72-L75")
- [MMLUtil.sendMMLIrReq()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/send/MMLUtil.java#L224-L243 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/send/MMLUtil.java#L224-L243")
- [RestConsts.SEND_MML_URL](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/infrastructure/constants/RestConsts.java#L27 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/infrastructure/constants/RestConsts.java#L27")

### 3.11 结果解析

采集服务返回：

```json
{
  "data": [
    {
      "neName": "AGCF01",
      "fdn": "NE=AGCF01,...",
      "retCode": 0,
      "report": "RETCODE = 0\n\n    双归属工作模式 = 互助非激活态\n    电路状态 = 正常\n    ..."
    }
  ]
}

```

`dealInvalidOutput()` 判断：

- 输出为空 → 失败；
- 含 `RETCODE=1` → 失败；
- 否则保留原始报文。

对应代码：[MMLCommandExecutor.dealInvalidOutput()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLCommandExecutor.java#L132-L154 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLCommandExecutor.java#L132-L154")

### 3.12 答案合成

`AgentOrchestrator.buildReport()`：

```text
originalAnswer  = "网元AGCF01查询结果：\nRETCODE = 0\n\n    双归属工作模式 = 互助非激活态\n    ..."
semanticSummary = LLM 生成的 3~5 句语义总结
modelContext    = originalAnswer + 输出参数说明

```

最终 `MMLService.returnResult()` 返回：

```json
{
  "status": "SUCCESS",
  "result": "...",
  "extInfo": {
    "originalAnswer": "...",
    "semanticSummary": "..."
  }
}

```

对应代码：

- [AgentOrchestrator.buildReport()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/AgentOrchestrator.java#L236-L254 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/AgentOrchestrator.java#L236-L254")
- [MMLService.returnResult()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L350-L385 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L350-L385")

### 3.13 完整数据流

```text
用户问题
  │
  ▼
IntentDecomposition
  └─ {objectType:"config", object:"1号电路状态", resourceType:"AGCF", resourceNames:["AGCF01"]}
       │
       ▼
MMLService.doExecuteQuery()
  ├─ UDMC 查网元 → {name:"AGCF01", type:"AGCF", vnfVersion:"V500R026C10", vnfDn:"..."}
  ├─ CommandFilter {productType:"AGCF", productVersion:"V500R026C10", neType:"AGCF"}
  │
  ▼
LLMDrivenMatcher.match()
  ├─ LLM 判断直接命令 → {isDirect:false, mmlCmd:""}
  ├─ RAG chatbi_mml_knowledge → ["DSP AGCFCCN","LST AGCFCCN","DSP AGCFCIRCUIT"]
  ├─ DB 过滤 → CommandMatch{commandName:"DSP AGCFCCN", score:96}
  └─ 高危检查 → isRisk:"no"，跳过
       │
       ▼
ExecutionPlan
  └─ executionOrder = ["DSP AGCFCCN"]
       │
       ▼
AgentOrchestrator
  ├─ KnowledgeRetriever → CommandKnowledge{parameters:[MN,CM,SC,EC]}
  ├─ MMLAgent.generateParams() → LLM → [{"MN":"1000","CM":"BRA","SC":"1"}]
  ├─ 必选参数校验 → 通过
  ├─ MMLCommandExecutor.buildMmlCommand() → DSP AGCFCCN:MN=1000,CM="BRA",SC=1;
  └─ MMLUtil.sendMML() → POST /rest/cmc/.../mmlBatchSync
       │
       ▼
采集服务返回
  └─ {retCode:0, report:"RETCODE = 0 ..."}
       │
       ▼
AgentOrchestrator.buildReport()
  ├─ originalAnswer  = 原始报文
  ├─ semanticSummary = LLM 总结
  └─ modelContext    = 原始报文 + 输出参数说明
       │
       ▼
MMLService.returnResult() → SUCCESS / CLARIFY / FAILED

```

## 四、SOP 分支：没有网元名称和类型

当意图中 `resourceNames` 和 `resourceType` 都为空时，走 `dealEmptyTypeAndName()`：

```text
LLM_MML_Agent_Sop_Prompt
  └─ 从用户问题提取 [{neType:"AGCF", mmlCommand:"DSP AGCFCCN"}]
       → 按 neType 查 UDMC 网元
       → batchExecute(mmlCommand, ...)
       → 汇总结果

```

对应代码：[MMLService.dealEmptyTypeAndName()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L319-L348 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L319-L348")、[MMLAgent.extractNeTypeAndMml()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java#L614-L657 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java#L614-L657")

## 五、异常与追问分支

| 场景     | 触发条件                  | 返回               |
| :----- | :-------------------- | :--------------- |
| 输入无效   | 网元名称/类型都为空且 SOP 也提取不到 | `FAILED`         |
| 网元不存在  | UDMC 查不到              | `FAILED`         |
| 命令无匹配  | RAG + DB 过滤后为空        | `FAILED`         |
| 匹配度过低  | top1 分数 < 90          | `CLARIFY`，返回候选命令 |
| 高危未确认  | `isRisk=yes` 且用户未确认   | `CLARIFY`        |
| 必选参数缺失 | 无条件/条件必选参数缺失          | `CLARIFY`，返回参数追问 |
| 命令下发失败 | 空输出或 `RETCODE=1`      | `FAILED`         |
| 无有效输出  | 所有网元原始报文为空            | `FAILED`         |

对应代码：[MMLService.java:104-155](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L104-L155 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L104-L155")、[MMLService.java:350-385](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L350-L385 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java#L350-L385")

## 六、知识与配置数据来源

| 数据            | 仓库内是否有具体内容             | 位置                                                                              | 用途                                              |
| :------------ | :--------------------- | :------------------------------------------------------------------------------ | :---------------------------------------------- |
| MML 语料 JSON   | 有，254 个文件              | `deployment/src/main/release/etc/mml/{zh,en}/`                                  | 命令、参数、依赖、输出字段                                   |
| 网元类型清单        | 有                      | `deployment/src/main/release/etc/mml/NeTypeList.json`                           | typeId ↔ displayName ↔ typeName                 |
| 命令索引表         | 有 DDL + Mapper，数据运行时生成 | `tbl_mml_commands`                                                              | 运行时命令查询                                         |
| 参数索引表         | 有 DDL + Mapper，数据运行时生成 | `tbl_mml_command_parameters`                                                    | 参数 schema、依赖、取值范围                               |
| RAG 知识库       | 仅注册配置，知识内容外部导入         | `chatbi_mml_knowledge`                                                          | 命令语义召回                                          |
| 网元信息          | 无，外部 REST 服务           | UDMC                                                                            | 网元名称、类型、版本、FDN                                  |
| MML Prompt 模板 | 有                      | `deployment/src/main/release/etc/llm_config/mml_prompt/MML_Prompt_{zh,en}.json` | Direct Query、Rerank、Param、Summary、SOP、Node、Risk |

运行时路径统一为 `appRoot/etc/...`，部署时由 `deployment/src/main/release` 下的内容拷贝过去。

### 6.1 MML 语料 JSON

仓库路径：

```text
deployment/src/main/release/etc/mml/zh/   130 个文件
deployment/src/main/release/etc/mml/en/   124 个文件

```

文件命名：

```text
{productType}#{version}#{neType}.json

```

实际文件示例：

- [AGCF#V500R026C10#ZH.json](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/deployment/src/main/release/etc/mml/zh/AGCF%23V500R026C10%23ZH.json "../deployment/src/main/release/etc/mml/zh/AGCF%23V500R026C10%23ZH.json")
- `deployment/src/main/release/etc/mml/zh/CloudUGW#V100R017C16#VNFP#ZH.json`
- `deployment/src/main/release/etc/mml/en/AGCF#V500R026C10#EN.json`

运行时路径：

```text
appRoot/etc/mml/{zh,en}/...

```

### 6.2 语料真实结构示例

`deployment/src/main/release/etc/mml/zh/AGCF#V500R026C10#ZH.json`：

```json
{
  "DSP AGCFCCN": {
    "command_name": "DSP AGCFCCN",
    "original_info": {
      "command_description": "查询1号电路状态",
      "command_function": "该命令用于请求系统显示指定的1号电路的运行状态。",
      "parameters": [
        {
          "parameter_id": "MN",
          "parameter_name": "ACU模块号",
          "description": {
            "取值范围": "数值范围：允许长度为 [1000 ~ 1119]",
            "可选必选说明": "必选参数",
            "参数含义": "用于请求系统显示哪个ACU模块下的1号电路的运行状态。"
          }
        }
      ],
      "isRisk": "no",
      "mustConfirm": "",
      "outputs": [
        {
          "item_name": "双归属工作模式",
          "explanation": "用于返回当前AGCF网元的工作模式。"
        }
      ]
    }
  }
}

```

对应文件：[AGCF#V500R026C10#ZH.json](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/deployment/src/main/release/etc/mml/zh/AGCF%23V500R026C10%23ZH.json "../deployment/src/main/release/etc/mml/zh/AGCF%23V500R026C10%23ZH.json")

### 6.3 网元类型清单

仓库路径：

- [deployment/src/main/release/etc/mml/NeTypeList.json](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/deployment/src/main/release/etc/mml/NeTypeList.json "../deployment/src/main/release/etc/mml/NeTypeList.json")

实际内容：

```json
[
  {"neTypeId": "62",   "displayName": "SBC",         "typeName": "SBC"},
  {"neTypeId": "56",   "displayName": "CSCF",        "typeName": "CSCF"},
  {"neTypeId": "64",   "displayName": "ATS",         "typeName": "ATS"},
  {"neTypeId": "9596", "displayName": "CloudSE2980", "typeName": "CloudSE2980"},
  {"neTypeId": "8257", "displayName": "CloudUGW",    "typeName": "vUGW"},
  {"neTypeId": "9588", "displayName": "UDM",         "typeName": "UDM"}
]

```

运行时路径：

```text
appRoot/etc/mml/NeTypeList.json

```

### 6.4 索引构建

`MMLIndexBuilder.init()` 在启动时异步执行，带 Redis 分布式锁：

```text
清空命令表/参数表
  → 读取 etc/mml/{zh,en} 下的语料文件
  → 只保留 LST / DSP 开头的查询命令
  → 写入命令表、参数表、依赖关系
  → 清理间接依赖

```

对应代码：[MMLIndexBuilder.buildIndex()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/data/MMLIndexBuilder.java#L123-L142 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/data/MMLIndexBuilder.java#L123-L142")、[MMLIndexBuilder.filteredMMLCmd()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/data/MMLIndexBuilder.java#L303-L312 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/data/MMLIndexBuilder.java#L303-L312")

### 6.5 命令索引表与参数索引表

建表 SQL：

- [deployment/src/main/release/init/install/sql/zenith/icnchatbiservicedb.sql:17-48](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/deployment/src/main/release/init/install/sql/zenith/icnchatbiservicedb.sql#L17-L48 "../deployment/src/main/release/init/install/sql/zenith/icnchatbiservicedb.sql#L17-L48")

```sql
CREATE TABLE tbl_mml_commands (
    PRODUCT_TYPE         VARCHAR(32) NOT NULL,
    PRODUCT_VERSION      VARCHAR(32) NOT NULL,
    COMMAND_NAME         VARCHAR(128) NOT NULL,
    COMMAND_DESCRIPTION  VARCHAR(1000),
    COMMAND_FUNCTION     VARCHAR(7000),
    NE_TYPE              VARCHAR(32),
    MATCH_DESCRIPTION    VARCHAR(8000),
    DEPENDENCY_JSON      VARCHAR(8000),
    ISRISK               VARCHAR(8),
    MUSTCONFIRM          VARCHAR(1000),
    UNIQUE(PRODUCT_TYPE, PRODUCT_VERSION, NE_TYPE, COMMAND_NAME)
);

CREATE TABLE tbl_mml_command_parameters (
    PRODUCT_TYPE            VARCHAR(32) NOT NULL,
    PRODUCT_VERSION         VARCHAR(32) NOT NULL,
    NE_TYPE                 VARCHAR(32),
    COMMAND_NAME            VARCHAR(128) NOT NULL,
    PARAMETER_ID            VARCHAR(128) NOT NULL,
    PARAMETER_NAME          VARCHAR(255),
    PARAMETER_TYPE          VARCHAR(128),
    RANGE_JSON              CLOB,
    DEPENDENCY_JSON         VARCHAR(8000),
    COMMAND_DEPENDENCY_JSON VARCHAR(8000),
    DESCRIPTION             CLOB,
    UNIQUE(PRODUCT_TYPE, PRODUCT_VERSION, NE_TYPE, COMMAND_NAME, PARAMETER_ID)
);

```

Mapper：

- [MMLCommandMapper.xml](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/resources/mybatis/zenith/MMLCommandMapper.xml "../service/src/main/resources/mybatis/zenith/MMLCommandMapper.xml")
- [MMLCommandParamsMapper.xml](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/resources/mybatis/zenith/MMLCommandParamsMapper.xml "../service/src/main/resources/mybatis/zenith/MMLCommandParamsMapper.xml")

注意：仓库里没有这两张表的业务数据。数据是启动时由 `MMLIndexBuilder` 从 `etc/mml` 语料解析后写入的。

### 6.6 RAG 知识库 chatbi_mml_knowledge

注册配置：

- [deployment/src/main/release/pub/knowledges/application.json:64](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/deployment/src/main/release/pub/knowledges/application.json#L64 "../deployment/src/main/release/pub/knowledges/application.json#L64")

```json
{
  "id": "chatbi_mml_knowledge",
  "type": "knowledge",
  "product": "Cloud Core Network",
  "domain": "ICN Master",
  "scene": "NOEMate",
  "name": "MML命令全量知识",
  "description": "MML命令全量知识（含命令输入/输出字段信息）",
  "version": "27.0.1",
  "vector_retriever": {"source": 0, "knowledge": 10, "title": 0},
  "text_retriever":   {"source": 0, "knowledge": 10, "title": 0}
}

```

索引名常量：

- [Consts.CHATBI_MML_KNOWLEDGE_INDEX](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/infrastructure/constants/Consts.java#L18 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/infrastructure/constants/Consts.java#L18")

```java
public static final String CHATBI_MML_KNOWLEDGE_INDEX = "chatbi_mml_knowledge";

```

知识内容不在本仓库。设计文档记录原始知识包在外部：

```text
RAG_Data_CloudCore/jsons/chatbi_mml_knowledge/chatbi_mml_knowledge_cn.jsonl

```

约 48940 条，导入 SeaVec 后建立索引。仓库里的 `application.json` 只负责注册索引和检索权重。

### 6.7 UDMC 网元信息

访问入口：

- [RestConsts.QUERY_VNF_URL](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/infrastructure/constants/RestConsts.java#L17 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/infrastructure/constants/RestConsts.java#L17")

```java
public static final String QUERY_VNF_URL = "/rest/resource/v3/instances/objects/SYS_UDMC_VNF";

```

调用代码：

- [NeInfoUtil.queryNeInfoUDMC()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/util/NeInfoUtil.java#L42-L56 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/util/NeInfoUtil.java#L42-L56")
- [NeInfoUtil.queryAllNeInfoFromUDMCByPage()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/util/NeInfoUtil.java#L126-L130 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/util/NeInfoUtil.java#L126-L130")

返回字段示例：

```json
{
  "name": "AGCF01",
  "type": "AGCF",
  "nrmNeType": "AGCF",
  "typeId": "64",
  "vnfVersion": "V500R026C10",
  "vnfDn": "NE=AGCF01,..."
}

```

仓库里没有网元数据，全部实时从 UDMC 查询。

## 七、LLM 调用点

| 阶段     | Prompt                         | 次数     |
| :----- | :----------------------------- | :----- |
| 命令匹配   | `LLM_MML_Direct_Query_Prompt`  | 1      |
| 命令匹配   | `LLM_MML_Rerank_Core_Prompt`   | 0\~1   |
| 多节点网元  | `LLM_MML_Node_Extract_Prompt`  | 0\~1   |
| 参数生成   | `LLM_MML_Agent_Param_Prompt`   | 1 / 命令 |
| 高危确认   | `LLM_MML_Risk_Confirm_Prompt`  | 0\~1   |
| 答案总结   | `LLM_MML_Agent_Summary_Prompt` | 1      |
| SOP 流程 | `LLM_MML_Agent_Sop_Prompt`     | 0\~1   |

模型统一为 `QWEN3P6`，通过 `NetrsnInferUtil.infer()` 调用。

### 7.1 Prompt 文件位置

MML 的 Prompt **不在** `service/src/main/resources/llm_config/prompt/`（那是意图分解和 NL2SQL 用的 `PromptConfigMgr` 体系），而是独立放在：

- 中文：[MML_Prompt_zh.json](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/deployment/src/main/release/etc/llm_config/mml_prompt/MML_Prompt_zh.json "../deployment/src/main/release/etc/llm_config/mml_prompt/MML_Prompt_zh.json")
- 英文：[MML_Prompt_en.json](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/deployment/src/main/release/etc/llm_config/mml_prompt/MML_Prompt_en.json "../deployment/src/main/release/etc/llm_config/mml_prompt/MML_Prompt_en.json")

部署后对应运行时路径：

```text
appRoot/etc/llm_config/mml_prompt/MML_Prompt_zh.json
appRoot/etc/llm_config/mml_prompt/MML_Prompt_en.json

```

文件结构：

```json
{
  "LLM_MML_Direct_Query_Prompt": {
    "slots": ["query"],
    "prompt": "你是一个命令提取助手...用户输入：{query}..."
  },
  "LLM_MML_Rerank_Core_Prompt": {
    "slots": ["query", "intent", "cmd_lines"],
    "prompt": "..."
  }
}

```

加载方式：`FillPromptUtil.loadConfig()` 根据系统语言选择 zh/en 文件，把每个 key 的 `slots` 和 `prompt` 读入内存；`fillPrompt(infoMap, promptName)` 按 `slots` 取参数并替换 `{slot}` 占位符。

对应代码：

- [FillPromptUtil.loadConfig()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/util/FillPromptUtil.java#L53-L71 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/util/FillPromptUtil.java#L53-L71")
- [FillPromptUtil.fillPrompt()](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/util/FillPromptUtil.java#L84-L99 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/util/FillPromptUtil.java#L84-L99")

### 7.2 Prompt 名称映射

代码里通过 `MML_PROMPT_MAP` 把业务名映射到 JSON key：

| 代码中的业务名             | JSON 中的 key                    | 使用位置                                    |
| :------------------ | :----------------------------- | :-------------------------------------- |
| `MML_Direct_Query`  | `LLM_MML_Direct_Query_Prompt`  | `LLMDrivenMatcher.judgeDirectQuery()`   |
| `MML_Rerank_Core`   | `LLM_MML_Rerank_Core_Prompt`   | `LLMDrivenMatcher.rerankCoreCommands()` |
| `MML_Agent_Param`   | `LLM_MML_Agent_Param_Prompt`   | `MMLAgent.generateParams()`             |
| `MML_Agent_Summary` | `LLM_MML_Agent_Summary_Prompt` | `MMLAgent.summary()`                    |
| `MML_Agent_Sop`     | `LLM_MML_Agent_Sop_Prompt`     | `MMLAgent.extractNeTypeAndMml()`        |
| `MML_Node_Extract`  | `LLM_MML_Node_Extract_Prompt`  | `MMLAgent.extractNode()`                |
| `MML_Risk_Confirm`  | `LLM_MML_Risk_Confirm_Prompt`  | `MMLAgent.judgeRiskConfirmation()`      |

映射定义在 [LLMDrivenMatcher.MML_PROMPT_MAP](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L80-L89 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java#L80-L89") 和 [MMLAgent.MML_PROMPT_MAP](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java#L66-L80 "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java#L66-L80")。

## 八、关键实现细节

1. **只索引查询命令**：建库时只保留 `LST` / `DSP`，避免把变更类命令纳入自动执行。
2. **命令注入防护**：`MMLUtil.genCmd()` 只取第一个分号前的命令。
3. **低匹配度追问**：top1 分数 < 90 不执行，返回候选命令。
4. **高危命令二次确认**：`isRisk=yes` 必须确认后才执行。
5. **必选参数校验**：缺失参数返回 `ClarifyQuestion`，不盲目下发。
6. **批量限流**：每 5 个网元一组，线程池 30\~50。
7. **传输层重试**：仅对 `RETCODE=110/100` 重试，最多 60 次，每次间隔 3 秒。
8. **多节点网元**：CloudUGW 等产品会先让 LLM 从节点列表中提取 `node`，再作为过滤条件。

## 九、已知风险点

1. **位域参数 List 分支可能生成空值**

   `MMLCommandExecutor.buildFieldValue()` 在 `validOptions` 非空时直接返回空串：
   ```java
   if (validOptions == null || validOptions.isEmpty()) {
       // 正常拼接
   }
   return "";   // validOptions 非空时返回空串

   ```
   如果命令配置了 `range_json` 且 LLM 返回 List 形式的位域参数，最终可能拼成 `PARAM=`。Map 分支 `buildFieldValueFromMap()` 也有同样问题。
2. **答案只取最后一个节点的原始输出**

   `AgentOrchestrator.buildOriginalAnswer()` 使用 `stepResults.getLast().getRawOutput()`。多节点依赖场景下，前面节点的输出只用于下游参数传递，不会展示给用户。
3. **按类型查询时只使用第一组参数**

   `MMLAgent.run()` 在 `isQueryNeType=true` 时：
   ```java
   Map<String, Object> params = paramsList.isEmpty() ? new HashMap<>() : paramsList.getFirst();

   ```
   如果 LLM 生成了多组参数，只有第一组会用于批量执行。
4. **索引每次启动全量重建**

   `MMLIndexBuilder` 启动时先 `deleteAll` 再全量插入，语料较大时会带来启动期数据库压力；目前通过 Redis 锁避免多实例并发重建。

## 十、参考代码

- [MMLService](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/service/MMLService.java")
- [LLMDrivenMatcher](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/matcher/LLMDrivenMatcher.java")
- [AgentOrchestrator](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/AgentOrchestrator.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/AgentOrchestrator.java")
- [MMLAgent](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLAgent.java")
- [MMLCommandExecutor](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLCommandExecutor.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/MMLCommandExecutor.java")
- [KnowledgeRetriever](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/KnowledgeRetriever.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/orchestration/KnowledgeRetriever.java")
- [MMLUtil](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/send/MMLUtil.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/send/MMLUtil.java")
- [MMLIndexBuilder](https://file+.vscode-resource.vscode-cdn.net/d%3A/code/agent-learn/ICNChatBIService/service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/data/MMLIndexBuilder.java "../service/src/main/java/com/huawei/maecn/icn/icnchatbiservice/domain/mml/data/MMLIndexBuilder.java")