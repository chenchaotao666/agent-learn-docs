# NL2SQL 逐步骤图解：每一步的输入、处理文件、输出与 Prompt

> 代码基线：master 分支（2026-11-12） 配套文档：笔记-nl2sql.md（架构与代码地图） 本文目标：用**一个贯穿例子**把 NL2SQL 流水线拆开，说明每一步"输入长什么样 → 哪个文件处理 → 输出长什么样 → 给 LLM 的 Prompt 长什么样"。
>
> 说明：文中表结构、SQL、LLM 回复均为**便于理解的构造示例**，字段名与真实产品元数据可能不同；但每一步的代码路径、函数、参数和 Prompt 模板均来自当前仓库真实代码。

---

## 0. 贯穿全文的例子

假设前端调用 Python 的 v2 接口：

```http
POST /rest/dte/smartbi/v2/nl2sql
Content-Type: application/json

```

请求体：

```json
{
  "question": "查询最近3天CPU利用率超过80%的服务器名称和厂商",
  "schema": {
    "logicalEntities": [
      {"name": "Server"},
      {"name": "KPI"}
    ]
  },
  "scenarios": ["perf_metrics"],
  "context": {"tenant": "demo"}
}

```

最终期望得到：

```json
{
  "sql": "SELECT `Server`.`name`, `Server`.`vendor` FROM `Server` INNER JOIN `KPI` ON `Server`.`id` = `KPI`.`dev_id` WHERE `KPI`.`cpu` > 80 AND `KPI`.`collect_time` >= '...' AND `KPI`.`collect_time` < '...'",
  "intentFunction": "def task(engine):\n    return engine.query(\"Server\")..."
}

```

下面按 12 步走完这条链路。

---

## 1. REST 接入：把 HTTP 请求变成 `intention` 字典

**处理文件**：chatbi/src/controller/nl2sql_controller.py

**入口**：`Nl2sqlController.nl2sql()`，nl2sql_controller.py:47

### 输入

上面的 HTTP JSON。

### 处理

1. `_parse_request(body)`（nl2sql_controller.py:180）取出：
   - `question`
   - `scenarios`（支持字符串逗号分隔或数组）
   - `context`
2. `_extract_tables(body)`（nl2sql_controller.py:199）从 `schema.logicalEntities[].name` 提取表名：
   ```python
   ["Server", "KPI"]

   ```
3. `_build_intention(...)`（nl2sql_controller.py:134）组装：
   ```python
   intention = {"question": question, "tables": tables}

   ```
4. 调用 `sql_flow(...)`（nl2sql_controller.py:93）。

### 输出

```python
intention = {
    "question": "查询最近3天CPU利用率超过80%的服务器名称和厂商",
    "tables": ["Server", "KPI"],
}
scenarios = ["perf_metrics"]
context = {"tenant": "demo"}

```

> 注意：`context` 非空会影响第 5 步——v2 接口会跳过 LLM 问题改写。

---

## 2. `sql_flow()`：组装统一的 `Intention` 对象

**处理文件**：chatbi/src/sql_flow/sql_flow\.py

**入口**：`sql_flow()`，sql_flow\.py:22

### 输入

第 1 步的 `intention` 字典、`scenarios`、`context`。

### 处理

```python
intention = copy.deepcopy(intention)
intention["question"] = intention.get("rewrite_question", intention["question"])
user_inputs = process_input(intention, conversation_id, chat_id)

```

随后构造 `Intention`（sql_flow\.py:42）：

```python
intent = Intention(
    chat_id=chat_id,
    question=question,                 # 预处理后的问题
    original_question=question,
    scenario=configurator.config["scenario"],   # 如 neosight
    domain_scope=DomainScope.SINGLE_DOMAIN,
    mask_question=hide_device_q,       # 原始未脱敏问题
    table_names=user_inputs.get("tables"),
    others=user_inputs,
    scenarios=scenarios or [],
    extra_context=context or {},
)

```

### 输出

```python
Intention(
    question="查询最近3天CPU利用率超过80%的服务器名称和厂商",
    original_question="查询最近3天CPU利用率超过80%的服务器名称和厂商",
    scenario="neosight",
    domain_scope=DomainScope.SINGLE_DOMAIN,
    table_names=["Server", "KPI"],
    scenarios=["perf_metrics"],
    extra_context={"tenant": "demo"},
)

```

---

## 3. 输入预处理：把实体/站点/客户/子网拼成"注意事项"

**处理文件**：chatbi/src/sql_flow/input_processor.py

**入口**：`process_input()`，input_processor.py:255

### 输入

`intention` 字典。除了 `question`/`tables`，还可能带：

```json
{
  "question": "查询20-11-09-30-11-59上故障电源的健康状态",
  "entities": [
    {
      "id": "20-11-09-30-11-59",
      "id_type": "MAC",
      "category": "机柜",
      "match_mode": "EXACT",
      "case_sensitive": false
    }
  ],
  "site": "南京机房",
  "customer": "华为云",
  "subnet": {"name": "核心网"}
}

```

### 处理

- `_collect_top_level_notes()`（input_processor.py:194）处理 `subnet` / `site` / `customer`。
- `_collect_entity_notes()`（input_processor.py:206）处理 `entities`、`alarm`、`sub_entities`。
- `_assemble_question()`（input_processor.py:245）把 note 拼到问题后面，中文用 `，注意：` 分隔。

### 输出

```python
user_inputs["question"] = (
    "查询20-11-09-30-11-59上故障电源的健康状态，注意： "
    "MAC为 '20-11-09-30-11-59' 的设备是机柜, "
    "站点名称为 '南京机房', 客户名称为 '华为云', '核心网'是一个子网, "
    "本查询中所有字符串值比较均需使用lower()函数以忽略大小写差异"
)
user_inputs["notes"] = [
    "MAC为 '20-11-09-30-11-59' 的设备是机柜",
    "站点名称为 '南京机房'",
    "客户名称为 '华为云'",
    "'核心网'是一个子网",
    "本查询中所有字符串值比较均需使用lower()函数以忽略大小写差异",
]

```

> 本文主例子没有 `entities`，所以 `question` 原样返回。

---

## 4. 加载元数据：生成 `table_schema` 和 `foreign_keys`

**处理文件**：chatbi/src/sql_flow/sqlflow2/flow/flow\.py

**入口**：`SQLFlow._core_process_flow()`，flow\.py:38

### 输入

```python
table_list = ["Server", "KPI"]

```

### 处理

```python
registry, global_fks = load_product()                       # flow.py:64
table_schema = get_prompt_context(table_list, registry, ...) # flow.py:65
foreign_keys = get_fks_prompt_context(...)                   # flow.py:66
engine = get_query_engine(table_list, registry, global_fks)  # flow.py:67

```

代码位置：flow\.py:64-67。

- `load_product()`（product_loader.py:44）：从元数据目录加载 YAML，构建 `SemanticViewRegistry` 和全局外键列表。读取的文件：
  - 逻辑表/视图：`logical_yaml/*.logical.yaml`、`*.view.yaml`（loader.py:119）
    - 测试夹具示例：AlarmRecord.logical.yaml、PhysicalServer.logical.yaml
  - 关联关系：`relation_yaml/*.relation.yaml`（loader.py:120）
    - 测试夹具示例：PhysicalServer_PhysicalServerDisk.relation.yaml
  - 产品目录映射：`config/products/<product>/transform_config.yaml`（yaml_config.py:8）；仓库内没有该文件，部署时由产品包提供
  - 未配置 `transform_config.yaml` 时的默认目录：`data/products/<product>/logical_yaml`、`data/products/<product>/relation_yaml`（loader.py:254-267）
  - 生产环境实际目录：元数据同步快照 `Constants().tmp_file_path/metadata-*`（snapshot.py），由 `AsyncMetaDataDownloader.get_metadata_path()` 提供
- `get_prompt_context()`（golden/prompt.py:295）：调用 `registry.get_prompt_context()`，最终走 `SemanticView.format2desc()`（silver/semantic.py:253）。
- `get_fks_prompt_context()`（golden/prompt.py:487）：只保留两端表都在 `table_list` 里的外键，并分成"自动关联 / 手动多关联 / 手动自关联"三节。
- `get_query_engine()`（golden/prompt.py:519）：把表别名、视图对象、核心字段注册进 `QueryEngine.catalog`，供后续执行 DSL 使用。

### 输出 1：`table_schema`（喂给 LLM）

```text
KPI
  """KPI 指标表"""
  id: string；[主键]；指标ID
  dev_id: string；必填；设备ID
  cpu: float；必填；CPU利用率
  mem: float；选填；内存利用率
  collect_time: string；必填；采集时间

Server
  """服务器表"""
  id: string；[主键]；服务器ID
  name: string；必填；服务器名称
  vendor: string；选填；厂商
  status: string；选填；状态

```

来源：`logical_yaml/*.logical.yaml` 中的表描述与字段描述（示例：AlarmRecord.logical.yaml、PhysicalServer.logical.yaml）。

### 输出 2：`foreign_keys`（喂给 LLM）

```text
### 自动关联
图例: A[x] ⟷ B[y/z] 表示 A 与 B 双向关联；方括号内为两表的关联字段（可用于 group_by/filter/select）
以下关系**禁止**调用on入参，由引擎自动解析，避免出错：
- Server[id] ⟷ KPI[dev_id]

```

来源：`relation_yaml/*.relation.yaml` 中的 `sourceEntityName / targetEntityName / cardinality / rule.condition`（示例：PhysicalServer_PhysicalServerDisk.relation.yaml）。

### 输出 3：`engine`（不喂给 LLM，只用于执行代码）

```python
QueryEngine(
    catalog={
        "Server": TableMeta(name="Server", table=<SemanticView>, core_columns=[...]),
        "KPI":    TableMeta(name="KPI",    table=<SemanticView>, core_columns=[...]),
    },
    global_fks=[ForeignKey(table="Server", column="id", ref_table="KPI", ref_column="dev_id")],
)

```

---

## 5. 问题改写：可选的一步

**处理文件**：chatbi/src/sql_flow/sqlflow2/infra/question_rewriter.py

**入口**：`QuestionRewriter.run()`，question_rewriter.py:255

### 关键分支

```python
from src._third_party.ibis.compiler_selector import get_context
if get_context() is not None:
    logger.info("v2 nl2sql request, skip question rewrite")
    intent = self.retriever.retrieve_user_preference_knowledge(intent=intent)
    return intent

```

- 本文例子传了 `"context": {"tenant": "demo"}`，`get_context()` 非空 → **跳过 LLM 改写**，只加载用户偏好知识。
- 如果请求不带 `context`，则走完整 LLM 改写。

### 完整改写时的输入

```python
intent.question = "查询最近3天CPU利用率超过80%的服务器名称和厂商"
intent.topk_preference_klgs = [...]   # 用户偏好知识，来自 KLG 检索

```

### 完整改写时的 Prompt

读取的配置文件：

- 改写 Prompt：chatbi/data/zh/sql_flow/prompts/sql_generation_align_preferences.yaml（英文：en）
- 偏好知识：DB `tbl_config` 的 `preferences`（JSONL），源文件示例：neosight preferences.jsonl、测试夹具

System Prompt（节选）：

来源：sql_generation_align_preferences.yaml 的 `system_prompt`。

````text
# 1. System Overview

This system parses and optimizes raw user questions. It interprets user intent,
identifies key entities and constraints, and restructures the query into a more
standardized, unambiguous statement.

# 2. Core Task

**Objective**: Rewrite user queries into more precise, canonical forms.

**Output Format**:

Return a JSON object with the rewritten query:

  ```json
{
"rewritten_query": "canonical_query_string"
}
  ```

# 3. Query Rewrite Rules
- 时间过滤条件保持原样，不要进行任何推理或者相关备注...
[[ klg_docs_str ]]

# 4. Practical Examples
[[ builtin_example ]]
[[ examples_str ]]

````

User Prompt（`main_template`）：

来源：同一文件的 `main_template.prompt` + `current_dialogue_template.prompt`。

```text
# User Input Query

**Query**: 查询最近3天CPU利用率超过80%的服务器名称和厂商

/no_think

```

### 完整改写时的输出

LLM 返回：

```json
{"rewritten_query": "查询最近3天内CPU利用率大于80%的服务器，返回服务器名称和厂商"}

```

代码用 `format_llm_content()`（question_rewriter.py:172）解析 JSON，取 `rewritten_query`；失败则回退原问题。

### 最终输出

```python
intent.question = "查询最近3天内CPU利用率大于80%的服务器，返回服务器名称和厂商"

```

### 一图看全

```text
本地 YAML base
  chatbi/data/zh/sql_flow/prompts/sql_generation_align_preferences.yaml
        │
        ├─ deep_merge ← DB tbl_config 扩展（按 scenario）
        ▼
self._tpl
        │
        ├─ system_prompt
        │    ├─ [[ klg_docs_str ]]   ← preferences.jsonl 的 knowledge
        │    ├─ [[ builtin_example ]] ← YAML 内置示例
        │    └─ [[ examples_str ]]    ← preferences.jsonl 的 examples
        │
        ├─ current_dialogue_template ← 用户原问题
        ├─ main_template             ← 拼上 /no_think
        └─ options.no_think_suffix
        ▼
messages = [system, user]
        ▼
LLM.chat(temperature=0.01)
        ▼
{"rewritten_query": "查询（IP不等于10.0.0.1 or 为NULL的IP）"}
        ▼
intent.question = 改写结果

```

一句话：**YAML 提供 Prompt 骨架和内置示例，**`preferences.jsonl`**&#xA0;提供动态知识/样例，两者渲染后拼成 messages，LLM 只负责输出改写后的&#xA0;**`rewritten_query`**。**

---

## 6. Few-shot 领域知识检索

**处理文件**：

- chatbi/src/sql_flow/sqlflow2/common/agent/knowledge_retriever/retriever.py
- chatbi/src/sql_flow/sqlflow2/common/agent/knowledge_retriever/scene_selector.py

**入口**：`NL2SQLAgent._get_fewshot_knowledge()`，nl2sql_agent.py:199

### 输入

```python
view_names = ["Server", "KPI"]
user_query = "查询最近3天内CPU利用率大于80%的服务器，返回服务器名称和厂商"
table_schema = <第 4 步输出 1>
foreign_keys = <第 4 步输出 2>
few_shot_data = get_scenes(scenarios=["perf_metrics"])   # 来自配置中心

```

`get_scenes()`（config_center/core.py:199）按 `scenarios` 从 DB 查 YAML 并合并；无场景时读默认知识。

读取的配置文件（场景知识包，上传后写入 `tbl_config`，运行时不再直接读文件）：

- 产品包：chatbi/pub/product/neosight/references/zh_CN/scenes.yaml
- 其他产品：imastercloud、noemate
- 英文版：neosight en_US
- 测试夹具：chatbi/tests/test_irflow_v2/test_common/pub/chatbi/references/zh_CN/scenes.yaml

场景配置结构（knowledge_retriever/base.py）：

```yaml
scenes:
  - name: perf_metrics
    alias: metric
    view_match_rules: ["KPI"]
    difficulty: difficult
    header: "性能指标相关查询说明..."
    sub_scenarios:
      - id: 1
        title: CPU 利用率
        trigger_condition: "问题涉及 CPU 使用率/利用率/负载"
        examples: ["CPU 利用率超过 80% 的服务器"]
        knowledge: |
          查询 CPU 利用率时使用 KPI.cpu 字段，单位是百分比...
      - id: 2
        title: 内存利用率
        ...

```

### 处理

1. 按 `view_match_rules`（表名）或 `regex_match_rules`（问题正则）匹配场景。
2. `difficulty=easy`：直接把 `header + prefix + 所有子场景 knowledge + suffix` 全量拼接，不调用 LLM。
3. `difficulty=difficult`：`LLMSceneSelector.batch_select()` 用一次 LLM 调用选出相关子场景编号。

### 输出

```text
性能指标相关查询说明...

查询 CPU 利用率时使用 KPI.cpu 字段，单位是百分比；
过滤阈值用 KPI.cpu > 80，不要写成 0.8。

```

来源：scenes.yaml 中 `scenes[].header / suffix / sub_scenarios[].knowledge`（测试夹具：fixture）。

这段文本会作为 `fewshot_knowledge` 注入第 7 步的 User Prompt。

---

## 7. Agent 主循环：拼 Prompt → 调 LLM → 提取代码

**处理文件**：

- chatbi/src/sql_flow/sqlflow2/common/agent/nl2sql_agent.py
- chatbi/src/sql_flow/sqlflow2/common/agent/prompts.py
- chatbi/src/sql_flow/sqlflow2/common/agent/llm_client.py

**入口**：`NL2SQLAgent.execute()`，nl2sql_agent.py:80

### 输入

```python
view_names = ["Server", "KPI"]
table_schema = <第 4 步输出 1>
foreign_keys = <第 4 步输出 2>
engine = <第 4 步输出 3>
user_ori_query = "查询最近3天CPU利用率超过80%的服务器名称和厂商"
user_query = "查询最近3天内CPU利用率大于80%的服务器，返回服务器名称和厂商"
few_shot_data = <第 6 步场景配置>
domain_scope = DomainScope.SINGLE_DOMAIN

```

### 处理

循环最多 `max_retries` 次（配置 chatbi/configs/settings.yaml:22，默认 4）：

```python
for attempt in range(self.config.max_retries):
    role = "Generator" if attempt == 0 else "Optimizer"
    system_prompt, user_prompt = self._build_prompts(...)
    generated_code = self._generate_and_extract_code(...)   # 调 LLM + 提取代码
    sec_passed, sec_error = self._verify_code_security(...) # 远程安全接口
    success, sql, error = executor.execute(generated_code)  # 本地执行 + 编译 SQL

```

Prompt 装配在 `PromptBuilder`（prompts.py:44）：

- `build_generator_system_prompt()`：`generator.system_prompt.intro` + `dsl_doc`
- `build_initial_user_prompt()`：渲染 `generator.user_prompt.template`
- 问题含"同比/环比"时，额外追加 sql_generation_compare.yaml 的 `dsl_doc_compare`

读取的配置文件：

- 生成器/优化器 Prompt：chatbi/data/zh/sql_flow/prompts/sql_generation.yaml（英文：en）
- COMPARE 扩展：chatbi/data/zh/sql_flow/prompts/sql_generation_compare.yaml（英文：en）
- 重试次数等运行参数：chatbi/configs/settings.yaml

### 输入给 LLM 的 System Prompt（真实模板，节选）

来源：chatbi/data/zh/sql_flow/prompts/sql_generation.yaml:606 的 `generator.system_prompt.intro` + `dsl_doc`。

````text
# Semantic DSL查询生成助手

你是一个SQL查询生成助手。用户会提供自然语言查询需求，你需要根据提供的表列信息和关联关系，
使用Semantic DSL编写Python查询代码。系统会将你的代码转换为SQL执行。以下是Semantic DSL的完整调用指南。

---

## 示例表结构
...
## 一、入口
### 常规查询入口 (query)
```python
class QueryEngine:
    def query(self, table_name: str) -> SemanticQuery
```
...
## 二、核心算子
1 select / 2 filter / 3 join / 4 group_by / 5 agg
6 order_by / 7 limit / 8 distinct / 9 union / 10 alias
...
## 九、避坑清单
...

````

### 输入给 LLM 的 User Prompt（真实模板渲染后）

来源：sql_generation.yaml:615 的 `generator.user_prompt.template`

````text
## 时间过滤

当前时间: 2026-11-12 17:50:00

## 时间过滤规则
1. **按需触发**：用户未明确提及时间词时，禁止擅自添加时间过滤。
2. **强制调用**：涉及时间的所有过滤操作，均必须调用 resolve_time_bounds 函数
3. **范围过滤**：必须用 `>=` / `<`，禁止用 `=`
...

## 表列信息

KPI
  """KPI 指标表"""
  id: string；[主键]；指标ID
  dev_id: string；必填；设备ID
  cpu: float；必填；CPU利用率
  collect_time: string；必填；采集时间

Server
  """服务器表"""
  id: string；[主键]；服务器ID
  name: string；必填；服务器名称
  vendor: string；选填；厂商

## 外键关联

### 自动关联
图例: A[x] ⟷ B[y/z] 表示 A 与 B 双向关联...
以下关系**禁止**调用on入参，由引擎自动解析，避免出错：
- Server[id] ⟷ KPI[dev_id]

## 执行代码上下文

```python
from common.layer.golden.engine import QueryEngine
from common.layer.golden.query import SemanticQuery
from common.utils import resolve_time_bounds

# engine已加载上述表列和关联数据
# 请补全task函数的实现

def task(engine: QueryEngine) -> SemanticQuery:
    pass
```

## 领域few-shot补充

性能指标相关查询说明...

查询 CPU 利用率时使用 KPI.cpu 字段，单位是百分比；
过滤阈值用 KPI.cpu > 80，不要写成 0.8。

## 用户查询问题

查询最近3天内CPU利用率大于80%的服务器，返回服务器名称和厂商

## DSL注意事项
1. 优先使用自动关联，避免手动关联
2. query()函数里面的表为主表，但最后select的字段不包含主表时，默认是返回主表的所有字段，注意此时的字段冲突。
3. 深入理解本Semantic DSL的 底层编译机制，注意引号规范，避开高频雷区和避坑清单章节里的常见易错点。

## 输出要求

1. 生成任务有速度要求，因此禁止在task函数内添加备注，合理控制代码换行，减少token占用；
2. 请直接输出Python代码块（```python```），包含完整的task函数实现。

示例：

```python
def task(engine: QueryEngine) -> SemanticQuery:
    return engine.query("Alarm").filter("severity = '紧急'").select("csn", "alarmName").limit(10)
```
/no_think

````

### LLM 原始输出

````text
```python
def task(engine: QueryEngine) -> SemanticQuery:
    start, end = resolve_time_bounds(anchor="past_3_day")
    return (
        engine.query("Server")
        .join("KPI")
        .filter("KPI.cpu > 80", f"KPI.collect_time >= '{start}'", f"KPI.collect_time < '{end}'")
        .select("Server.name", "Server.vendor")
    )
```

````

### 提取后的代码

`LLMWrapper.extract_implementation()`（llm_client.py:69）用正则提取 ` ```python ... ``` ` 内容，并去掉 `from common.` 开头的行，得到：

```python
def task(engine: QueryEngine) -> SemanticQuery:
    start, end = resolve_time_bounds(anchor="past_3_day")
    return (
        engine.query("Server")
        .join("KPI")
        .filter("KPI.cpu > 80", f"KPI.collect_time >= '{start}'", f"KPI.collect_time < '{end}'")
        .select("Server.name", "Server.vendor")
    )

```

随后 `compress_python_code()`（nl2sql_agent.py:25）用 `tokenize` 去注释、压缩空行。

---

## 8. 安全校验：两道闸门

### 8.1 远程安全接口

**处理文件**：nl2sql_agent.py:275 `_verify_code_security()`

**输入**：

```python
{"type": "nl2python", "content": "<第 7 步提取的代码>"}

```

**处理**：POST `/rest/naie/guardrail/v1/application-sec/check`

**输出**：

```python
{"status": true}          # 通过
{"status": false, "error_msg": ["存在危险调用"]}   # 不通过

```

### 8.2 本地 AST 沙箱

**处理文件**：chatbi/src/sql_flow/sqlflow2/common/agent/code_sandbox.py

**入口**：`check_code_safety()`，code_sandbox.py:113

**输入**：同一段代码。

**处理**：AST 白名单校验：

- 禁止 `import`
- 禁止 `try/except/raise/assert`
- 禁止 `lambda` / 推导式 / 循环 / `if` / `with`
- 禁止 `__import__`、`eval`、`exec`、`open`、`getattr` 等
- 禁止双下划线属性（`__class__` 等）
- 只允许 `Module/FunctionDef/Assign/Return/Call/Attribute/JoinedStr/...` 等节点

**输出**：

```python
(True, "")     # 通过
(False, "[安全拦截]: 生成的代码 第 3 行 禁止 import 语句...")   # 不通过

```

不通过时，错误信息会写入 `context`，进入下一轮 Optimizer 重写。

---

## 9. 执行代码并编译成 SQL

**处理文件**：

- chatbi/src/sql_flow/sqlflow2/common/agent/executor.py
- chatbi/src/sql_flow/sqlflow2/common/layer/golden/engine.py
- chatbi/src/sql_flow/sqlflow2/common/layer/golden/query.py
- chatbi/src/sql_flow/sqlflow2/common/layer/golden/parser.py

**入口**：`CodeExecutor.execute()`，executor.py:34

### 输入

```python
code = <第 7 步提取的代码>
engine = <第 4 步输出 3>
dialect = "dtesql"

```

### 处理

1. `_parse_implementation()` 再兜底提取一次代码。
2. `check_code_safety()` 本地 AST 校验。
3. `_prepare_execution_environment()`（executor.py:91）构造受限全局变量：
   ```python
   {
       "engine": engine,
       "QueryEngine": QueryEngine,
       "SemanticQuery": SemanticQuery,
       "datetime": datetime,
       "timedelta": timedelta,
       "resolve_time_bounds": resolve_time_bounds,
       "__builtins__": {受限内置函数},
   }

   ```
4. `exec(code, exec_globals, local_vars)` 定义 `task`。
5. `task(engine)` 执行，得到 `SemanticQuery` 对象。
6. `_validate_result()` 检查返回类型必须是 `SemanticQuery`。
7. `query_result.to_sql(dialect="dtesql", pushdown=True)` 编译成 SQL。

### Ibis 在这里怎么被使用

关键认知：`task(engine)`**&#xA0;执行阶段不会生成 Ibis 表达式**。DSL 的 `.join/.filter/.select` 只是把字符串记进 `SemanticQuery._state`；Ibis 要到 `to_sql → compile()` 才真正出现。

```text
task(engine)                → SemanticQuery（只有 _state，无 Ibis）
query_result.to_sql(...)    → compile() 才开始构造 ibis.Expr
                            → ibis_ext.to_sql() 转 sqlglot AST → SQL

```

#### 1. `engine.catalog` 里存的是 `SemanticView`，不是裸 Ibis 表

engine.py:10-28

```python
@dataclass
class TableMeta:
    name: str          # 逻辑表名
    table: Any         # SemanticView 或 ibis.Table
    core_columns: List[str]

class QueryEngine:
    def __init__(self, catalog, global_fks):
        self.catalog = catalog
        self.global_fks = global_fks

```

`SemanticView` 内部持有 `self._table_expr`（silver/semantic.py:73），并通过 `to_expr()` 暴露给 Ibis：

```python
def to_expr(self) -> ibis.Table:
    """ibis.to_sql() 不认识 SemanticView，需要调用 to_expr() 转 ibis.Table"""
    return self._table_expr

```

#### 2. 解包：`extract_ibis_expr`

utils/**init**.py:90-101

```python
def extract_ibis_expr(query_result):
    if hasattr(query_result, "to_expr"):
        return query_result.to_expr()
    return query_result

```

`compile()` 里所有表都先经过这一步，统一成 `ibis.Table`：

```python
table_map = self._build_table_map(...)
unboxed_map = {k: extract_ibis_expr(v) for k, v in table_map.items()}

```

#### 3. pushdown：Ibis 的 `select`

query.py:1799-1813

```python
def _apply_pushdown_col_select(self, t, needed_cols, phys_name):
    ...
    if valid_cols:
        t = t.select(*valid_cols)   # 只投影依赖嗅探出来的列
    return t

```

对应 SQL 的列裁剪，例如 `Server` 只保留 `id/name/vendor`。

#### 4. JOIN：Ibis 的 `join`

query.py:1930-1965

```python
# 复合谓词
on_expr = translator.parse_string(fk.join_predicate)
ctx.fat_table = ctx.fat_table.join(
    right_table_expr, on_expr,
    how=j["how"], lname="{name}", rname="{name}_" + right_logic
)

# 单等值谓词
join_cond = left_table_expr[left_col] == right_table_expr[right_col]
ctx.fat_table = ctx.fat_table.join(
    right_table_expr, join_cond,
    how=j["how"], lname="{name}", rname="{name}_" + right_logic
)

```

`rname="{name}_KPI"` 会让右表列带后缀，避免多表同名列冲突。

#### 5. 业务算子：Ibis 的 filter / group_by / aggregate / select / order_by / limit

query.py:2032-2085

```python
t = self._apply_windows(...)        # t.mutate(...)
t = self._apply_filters(...)        # t.filter(...)
t = self._apply_aggregations(...)   # t.group_by(gb).aggregate(*aggs)
t = self._apply_havings(...)        # t.filter(...)
t = self._apply_projections(...)    # t.select(...)
t = self._apply_order_bys(...)      # t.order_by(...)
return self._apply_modifiers(t)     # t.distinct() / t.limit(...)

```

具体调用点：

- filter：query.py:2203 `t.filter(*[translator.parse_string(expr) ...])`
- aggregation：query_agg.py:137 `t.group_by(gb).aggregate(*aggs)`
- select：query.py:2269 `t.select(*exprs)`
- limit：query.py:2335 `t.limit(n, offset=...)`

#### 6. 字符串 → Ibis 表达式：`IbisTranslator`

DSL 的算子参数是 SQL 字符串，例如 `"KPI.cpu > 80"`。翻译器先用 sqlglot 解析成 AST，再走访问器生成 Ibis 表达式：

parser.py:418-462

```python
def parse_string(self, sql_expr: str, is_select: bool = False) -> ibis.Expr:
    node = self._parse_expr_with_keyword_fallback(sql_expr)
    ...
    res = self._walk(node)
    if hasattr(res, "to_expr"):
        return res.to_expr()
    return res

```

所以同一条链路里出现了两次 sqlglot：

| **阶段**                        | **输入**                   | **输出**                  |
| ----------------------------- | ------------------------ | ----------------------- |
| `IbisTranslator.parse_string` | DSL 字符串 `"KPI.cpu > 80"` | sqlglot AST → Ibis Expr |
| `DTESQLCompiler.to_sqlglot`   | Ibis Expr                | sqlglot AST → SQL       |

#### 7. Ibis → SQL：`to_sql` 的后半段

query.py:935-957

```python
resulted_sql = compile2sql(expr)   # ibis_ext.to_sql

```

ibis_ext.py:28-47

```python
dialect = resolve_dialect(expr, **kwargs)          # → "dtesql"
compiler = CompilerRegistry.instance().get(dialect) # → DTESQLCompiler
out = compiler.to_sqlglot(expr, **kwargs)           # Ibis AST → sqlglot AST
sql = ";\n".join(q.sql(dialect=compiler.dialect, pretty=pretty) for q in queries)
sql = optimize_sql(sql, custom_optimize_rules(sql), compiler.dialect, pretty)
return SQLString(sql)                               # str 子类

```

#### 8. 一个具体例子

DSL：

```python
def task(engine):
    return (
        engine.query("Server")
        .join("KPI")
        .filter("KPI.cpu > 80")
        .select("Server.name", "Server.vendor")
        .limit(10)
    )

```

编译过程中的 Ibis 形态（伪代码）：

```python
# 1. 取表
t_server = extract_ibis_expr(engine.catalog["Server"].table)   # ibis.Table
t_kpi    = extract_ibis_expr(engine.catalog["KPI"].table)

# 2. pushdown 列裁剪
t_server = t_server.select("id", "name", "vendor")
t_kpi    = t_kpi.select("dev_id", "cpu")

# 3. JOIN
fat = t_server.join(t_kpi, t_server.id == t_kpi.dev_id,
                    how="inner", lname="{name}", rname="{name}_KPI")

# 4. filter
fat = fat.filter(fat["cpu_KPI"] > 80)

# 5. select
fat = fat.select(fat["name"], fat["vendor"])

# 6. limit
fat = fat.limit(10)

```

最后：

```python
sql = ibis_ext.to_sql(fat)   # DTESQLCompiler → sqlglot → DTESQL 文本

```

#### 9. 为什么中间要经过 Ibis

- **表达式可组合**：`join/filter/aggregate/select` 都是不可变表达式，链式组合不会拼错 SQL 文本
- **类型与 schema 校验**：Ibis 在构造阶段就能发现列不存在、类型不匹配
- **方言隔离**：同一棵 Ibis 树可以编译成 `dtesql` / `postgres` / `mysql`
- **交给 sqlglot 优化**：Ibis 只负责语义树，SQL 文本优化由 sqlglot 规则完成

### 输出

`(success, sql, error)`：

```python
(
    True,
    "SELECT `Server`.`name`, `Server`.`vendor` "
    "FROM `Server` INNER JOIN `KPI` ON `Server`.`id` = `KPI`.`dev_id` "
    "WHERE `KPI`.`cpu` > 80 "
    "AND `KPI`.`collect_time` >= '2026-11-09 00:00:00' "
    "AND `KPI`.`collect_time` < '2026-11-12 00:00:00'",
    ""
)

```

> 这里的 SQL 是**示意**：真实 SQL 由 `SemanticQuery` 状态机 + ibis + sqlglot 编译，字段引号、JOIN 顺序、时间格式可能不同。

---

## 10. 失败重试：Optimizer 带着报错再生成

**处理文件**：nl2sql_agent.py:126、prompts.py:115

### 输入

第 1 次执行失败时，`context.execution_history` 记录：

```python
[
    {"attempt": 1, "code": "<错误代码>", "error": "AttributeError: 'Table' object has no attribute 'cpu_usage'", "success": False}
]

```

### Optimizer User Prompt（真实模板渲染后，节选）

来源：sql_generation.yaml:683 的 `optimizer.system_prompt` + `optimizer.user_prompt.template`。

````text
## 当前时间
当前时间: 2026-11-12 17:50:00
...

## 表列信息
KPI
  """KPI 指标表"""
  cpu: float；必填；CPU利用率
...

## 外键关联
- Server[id] ⟷ KPI[dev_id]

## 用户查询问题
查询最近3天内CPU利用率大于80%的服务器，返回服务器名称和厂商

## 对话历史

以下是之前的对话记录，包括生成的代码和错误信息：

### 第 1 轮

**生成代码:**
```python
def task(engine):
    return engine.query("Server").join("KPI").filter("KPI.cpu_usage > 80")
```

**报错:**
```
AttributeError: 'Table' object has no attribute 'cpu_usage'
```

## DSL注意事项
1. 优先使用自动关联，避免手动关联
...
## 输出要求
请仔细按照`对话历史`中的错误信息修复代码，禁止返回重复代码，避免换行和禁用备注。

````

### 输出

LLM 返回修复后的代码：

```python
def task(engine):
    start, end = resolve_time_bounds(anchor="past_3_day")
    return (
        engine.query("Server")
        .join("KPI")
        .filter("KPI.cpu > 80", f"KPI.collect_time >= '{start}'", f"KPI.collect_time < '{end}'")
        .select("Server.name", "Server.vendor")
    )

```

成功则跳出循环；4 次都失败则返回 `AgentStatus.MAX_RETRIES_EXCEEDED`。

---

## 11. SQL 后处理：补列 + 改引号

**处理文件**：

- chatbi/src/sql_flow/sql_flow\.py:59
- chatbi/src/sql_flow/components/sql_rewriter.py
- chatbi/src/sql_flow/components/rewrite.py

### 输入

```sql
SELECT `Server`.`name`, `Server`.`vendor` FROM ...

```

### 处理

1. `SQLRewriter(table_names=intent.table_names)`（sql_rewriter.py:26）加载表元数据，读取列的 `displayGroup` 标签。
2. `rewriter.run(sql)`（sql_rewriter.py:101）调用 `rewrite_sql()`：
   - 如果 SELECT 中出现某列，且同表其他列与它共享 `displayGroup`，自动把同组列一起注入 SELECT。
   - 最外层 SELECT 的 AS 别名做表前缀化。
3. `sql = sql.replace('"', "`")`（[sql_flow.py:64](../../chatbi/src/sql_flow/sql_flow.py)）：ibis 生成的`"字段"\` 统一改成反引号。

### 输出

```sql
SELECT `Server`.`name`, `Server`.`vendor`, `Server`.`id` AS `Server_id`
FROM `Server` INNER JOIN `KPI` ON `Server`.`id` = `KPI`.`dev_id`
WHERE `KPI`.`cpu` > 80 ...

```

> `Server.id` 是否被注入取决于元数据里 `id` 与 `name` 是否配置了同一个 `displayGroup`。

---

## 12. 返回结果：SSE 推给前端

**处理文件**：nl2sql_controller.py:154 `_publish_success()`

### 输入

```python
sql = <第 11 步输出>
intent_function = result.final_code   # 第 7 步最终成功的 DSL 代码

```

### 处理

构造 `ChatResp` 并通过 `EventBus` 发布：

```python
final_resp = ChatResp(
    conversation_id=conversation_id,
    chat_id=chat_id,
    question=question,
    status="finished",
    answer=Answer(answer=[{"sql": sql, "intentFunction": intent_function}]),
)
EventBus().publish(Event(EventType.Message, conversation_id, chat_id, final_resp))

```

### 输出（SSE 数据）

```json
{
  "conversation_id": "conv_1a2b3c4d",
  "chat_id": "chat_5e6f7a8b",
  "question": "查询最近3天CPU利用率超过80%的服务器名称和厂商",
  "status": "finished",
  "answer": {
    "answer": [
      {
        "sql": "SELECT `Server`.`name`, `Server`.`vendor` FROM ...",
        "intentFunction": "def task(engine):\n    start, end = resolve_time_bounds(...)..."
      }
    ]
  }
}

```

---

## 13. 全链路一览表

| **步骤** | **处理文件**                                                           | **输入**                                         | **输出**                                      |
| ------ | ------------------------------------------------------------------ | ---------------------------------------------- | ------------------------------------------- |
| 1      | controller/nl2sql_controller.py                                    | HTTP JSON                                      | `intention` 字典 + `scenarios` + `context`    |
| 2      | sql_flow/sql_flow\.py                                              | `intention` 字典                                 | `Intention` 对象                              |
| 3      | sql_flow/input_processor.py                                        | `Intention` 字典 + entities/site/customer/subnet | 拼接了 note 的 `question`                       |
| 4      | sqlflow2/flow/flow\.py + golden/prompt.py                          | `table_names`                                  | `table_schema`、`foreign_keys`、`QueryEngine` |
| 5      | sqlflow2/infra/question_rewriter.py                                | 原问题 + 偏好知识                                     | 改写后问题（v2 传 context 时跳过）                     |
| 6      | knowledge_retriever/retriever.py                                   | 表名 + 问题 + 场景配置                                 | `fewshot_knowledge` 文本                      |
| 7      | common/agent/nl2sql_agent.py + prompts.py + llm_client.py          | 上述全部上下文                                        | LLM 原始回复 → Python DSL 代码                    |
| 8      | common/agent/code_sandbox.py + nl2sql_agent.py                     | DSL 代码                                         | 安全通过 / 拒绝原因                                 |
| 9      | common/agent/executor.py + golden/engine.py + query.py + parser.py | DSL 代码 + `engine`                              | SQL 字符串 / 报错                                |
| 10     | nl2sql_agent.py + prompts.py                                       | 历史代码 + 报错                                      | 修复后的 DSL 代码                                 |
| 11     | components/sql_rewriter.py + sql_flow\.py                          | SQL                                            | 补列、反引号化后的最终 SQL                             |
| 12     | controller/nl2sql_controller.py                                    | 最终 SQL + DSL 代码                                | SSE `ChatResp`                              |

---

## 14. Prompt 文件位置速查

| **Prompt**                 | **本地文件**                                                                                | **加载函数**                                        |
| -------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------- |
| 生成器/优化器 System+User Prompt | chatbi/data/zh/sql_flow/prompts/sql_generation.yaml（英文：en）                              | `get_sql_generation_prompt()`                   |
| 同比/环比 COMPARE 知识           | chatbi/data/zh/sql_flow/prompts/sql_generation_compare.yaml（英文：en）                      | `get_sql_generation_compare_prompt()`           |
| 问题改写                       | chatbi/data/zh/sql_flow/prompts/sql_generation_align_preferences.yaml（英文：en）            | `get_sql_generation_align_preferences_prompt()` |
| 场景检索                       | chatbi/pub/product/neosight/prompts/zh_CN/sql_generation_refine_scenes.yaml（测试：fixture） | `get_sql_generation_refine_scenes_prompt()`     |
| 场景 few-shot 配置             | chatbi/pub/product/neosight/references/zh_CN/scenes.yaml（测试：fixture）                    | `get_scenes()`                                  |
| 单位换算说明                     | sql_generation.yaml 的 `unit_prompt.template`                                            | `_render_unit_template()`                       |

> 加载优先级：本地 base 文件 + DB extension 做 `deep_merge`（config_center/core.py:278）。DB 无数据时回退纯本地 base。

---

## 15. 最容易看错的三个点

1. **LLM 不直接生成 SQL** LLM 只生成 `def task(engine): ...` 的 Python DSL 代码；SQL 由 `SemanticQuery.to_sql()` 确定性编译。所以 `intentFunction` 字段返回的是这段 Python 代码，而不是 SQL。
2. `join`**&#xA0;默认不写&#xA0;**`on` Prompt 明确要求优先自动关联，底层用外键图 BFS 找最短路径。手写 `on` 会绕过白名单校验，是重点防错项。
3. **v2 接口默认跳过问题改写** `QuestionRewriter.run()` 里 `get_context() is not None` 时直接返回（question_rewriter.py:257）。只有请求不带 `context` 才走 LLM 改写。

---

## 16. 未执行项

- 本文示例未在本地实际运行：当前 `.venv` 缺少 `yaml`、`ibis`、`sqlglot` 等依赖，无法启动完整链路。
- 示例中的表名、字段、SQL、LLM 回复均为构造值，用于说明数据形状；真实输出以运行时元数据和模型返回为准。