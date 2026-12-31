---
name: harness-alioth-upstream-merge
description: 在 deepseek-harness 的 Alioth fork 分支上定期合并上游 master 并推送到 fork 时使用：合并后门禁债务（casts 基线/ rescope 跳过/fork 包版本）、lockfile 自动合并破损的基底重建与刷新取舍、CI=true 下 pnpm run 失效的绕法、下游 dsh-alioth install 覆盖本机链接的修复、推送与镜像自拉核验。上游不收外部 issue/PR，演进只在本 fork。
---

# Harness Alioth 分支合并上游

上游 `deepseek-ai/deepseek-harness` **不接受外部 issue/PR**：一切改动留在本 fork（`William-d-zk/deepseek-harness` 的 `Alioth` 分支），仅定期合并上游。合并后的门禁债务与本地环境陷阱是本流程的主要成本。

## 0. 现状判据

```sh
git fetch -q upstream master && git fetch -q origin master
git rev-list --left-right --count upstream/master...HEAD   # 上游领先/本地领先
```
镜像 `upstream`（mirror.isahl.com）可能滞后于直连 `origin`（github）；两者不一致时以 `origin` 为准。

## 1. 合并（共享 checkout 有他线脏文件时走 worktree）

```sh
git worktree add --detach /tmp/wt-merge HEAD
ln -sfn "$PWD/node_modules" /tmp/wt-merge/node_modules   # 必需，否则 tsx 门禁解析不到依赖
cd /tmp/wt-merge && git merge --no-commit --no-ff upstream/master
# ⚠️ worktree 里提交一律定向 git add <paths>，绝不能 git add -A：worktree 根的
# node_modules 链接与包级 node_modules 链接会作为仓库同路径被暂存（2026-10-28
# 曾把 382 个链接提交进合并提交，ff 后主 checkout 的真实 node_modules 目录被
# 自引用符号链接替换、tsx 全挂；修复＝git rm --cached 全部链接 + commit --amend
# + 删链接 + corepack pnpm install 重装）。
```
冲突取舍：门禁脚本/基线取**含实现**的一侧；测试文件取语义更优的一侧。上游新带的 `.snap` 取上游侧提交；本机 vitest 5 会把 `test.each` 的键改写成无引号形态（见 §4），运行产物不提交。双语配对哈希侧车（`docs/*.i18n.yaml`）两侧都会变：按合并后实际内容用 `node_modules/.bin/tsx scripts/verify-translation-pairing.ts --write <pair>.md` 重录。pre-commit 的 translation pairing 钩子校验 staged 字节，`--write` 之后必须重新 `git add` 再 commit，否则首次 commit 被拦。落回主 checkout 用 `git merge --ff-only <sha>`（先 `git restore --staged --worktree -- <同名脏文件>`，否则 ff 被拒）。

## 2. 合并后门禁债务（按序，全部用 tsx 直跑）

`CI=true` 环境下 `pnpm run <script>` 会先做 frozen-lockfile 校验并抛 `ERR_PNPM_OUTDATED_LOCKFILE`；本分支 lockfile 是机器本地产物，不要为此改 lockfile 语义 —— 直接用底层命令：

```sh
N=node_modules/.bin/tsx
$N scripts/check-workspace-constraints.ts    # ① fork 本地包版本必须等于根版本（如 dsh-page-feedback 随每次上游 release bump）；vendor 引用必须是 workspace:~
$N scripts/verify-no-unknown-casts.ts        # ② 报 remove retired baseline entries → 用 --prune 重生成（合并解析会退役断言）
$N scripts/rescope-vendor.ts --check         # ③ 报 residue → 该文件把 vendored 包名当成产品数据写在字符串字面量里 → 往 GENERIC_SKIPS 加 { file, upstream: [...] }
$N scripts/verify-package-dependencies.ts    # ④
```

⑤ 每次合并后重算生成文档（fork 源码行号偏移会让上游侧的 catalog 全部过期；2026-12-04 四处同时过期）：

```sh
env -u CI pnpm run gen-persistence-catalog && env -u CI pnpm run gen-client-catalog \
  && env -u CI pnpm run gen-config-catalog && env -u CI pnpm run gen-doc-graphs
```

`gen-cordis-catalog` 是第五处：`cordis-catalog.spec.ts` 对着**构建后 lib** 逐字节校验 committed 产物（2026-12-08 首次暴露），手工拼进 `api-catalog.ts`/`slot-catalog.ts` 的共存条目必须以它重算收口，且要在 `build:artifacts` 之后跑。

注意：上游 master **自身**的 `rescope-vendor:check` 就是红的（2026-09-24：`packages/extensions/ui-cordis/src/client/CordisPreparingRow.tsx`），所以第 ③ 步在上游新增 ui-cordis 卡片行后几乎必然要补条目。

## 3. lockfile 与本地环境

**git 对 `pnpm-lock.yaml` 的自动合并必然语义破损，每次合并后先重建再验**：本分支 `pnpm-workspace.yaml` 把 react/react-dom 钉在 19.2.8、`@types/react` 钉 `^19.2.17`（AliothStudio 对齐），上游在 react 18 线；git 会不带冲突标记地文本合并 lockfile，产物缺上游侧条目（2026-10-18：`ERR_PNPM_LOCKFILE_MISSING_DEPENDENCY: no entry for 'react@18.3.1'`），`pnpm install --fix-lockfile` 修不动。取本分支合并前一侧的 lockfile 作解析基底（合并未提交用 `git checkout HEAD -- pnpm-lock.yaml`；已提交用 `git checkout HEAD^1 -- pnpm-lock.yaml`），然后重装：

```sh
env -u CI pnpm install    # 在分支基底上收编上游新依赖；健康标志：相对基底净增行、无删行
```

**`xlsx` 的 URL 依赖会卡死整个 install**（2026-12-08）：`xlsx@https://cdn.sheetjs.com/...` 不走 registry 镜像，本网络对 Cloudflare IP 的 TCP 443 直连被阻断（HEAD 能回、GET 0 字节），pnpm 对 URL 依赖的 resolution 缓存过期后每次 install 都强制重新 fetch，连 `--offline`、`--lockfile-only` 都绕不开。绕过流程：从 GitHub 找 vendored 同字节 tarball（`gh api` code search `filename:xlsx-0.20.3.tgz` → git blobs API 取 base64，`shasum -a 512` 必须等于 lockfile 的 integrity）、本地起 MITM CONNECT 代理对该域名终止 TLS 返回同一字节流、`https_proxy` 指向代理、`~/.npmrc` 临时加 `strict-ssl=false`（pnpm 的 Rust fetch 认 .npmrc 不认 npm_config_ 环境变量）——完成后立即还原 `~/.npmrc` 并停代理。metadata 缓存 TTL 内的后续 install 不再触发 fetch。

```sh
env -u CI pnpm install            # 刷新 lockfile（收编兄弟仓 manifest 的 specifier 变化）；必须 env -u CI
env -u CI pnpm install --force    # 下游 dsh-alioth 在本机跑过 install 后必需：普通 install 报 Already up to date 不会重链
readlink packages/client/ui-agent-preset/node_modules/react   # 应指向本仓 ../../../../node_modules/.pnpm/...，指向 dsh-alioth 即为被覆盖
```

提交 lockfile 前先验可重复：连跑两次 `--lockfile-only` 第二次应报 `Already up to date`。已知不变量：`CI=true pnpm install --frozen-lockfile` 仍会报 `../dsh-chess/packages/app-session-bridge` 的 `@deepseek-ai/schemastery` override（harness `overrides` 跨到兄弟仓 importer，pnpm 自相矛盾，非本仓可解）。

**下游链接覆盖的机制**：`dsh-alioth/pnpm-workspace.yaml` 把 `../deepseek-harness/packages/*/*`、`vendor/*`、`apps/*`、`native/*` 列为成员（下游消费上游源码），所以在那边 install 会替 harness 包写指向 dsh-alioth virtual store 的链接；此后 harness 全量单测会大面积挂（`Invalid hook call`、exceljs/saxes/zod 跨仓解析、typert 快照路径 mismatch）。修复＝上面的 `--force`。

## 4. 验证与推送

```sh
node_modules/.bin/tsx scripts/gen-third-party-notices.ts   # lockfile/manifest 变动后确认通知文件无漂移
pnpm run build                                             # hygiene 的 publint 会校验 tsdown 产物（gateway ./client 拆 node/browser 后必建）
pnpm run hygiene                                           # lockfile 一致时可直接跑；34 项左右应全绿
pnpm run lint                                              # 不在 hygiene 里；oxlint 1.82 的类型感知规则只扫 fork 侧，大合并后必跑。tsgolint 常驻 ~5GB RSS 到跑完为止：全仓类型图只加载一份跨线程共享，实测 2 与 12 线程 RSS 都是 ~5GB、时长都是 ~110s（DSH_OXLINT_THREADS 只压 CPU 不压内存；VSZ ~460GB 是 arena 地址空间预约，非实占）。跑前先确认包级链接没被 dsh-alioth 覆写（见 §3），毒链接的类型图会以 error-typed 级联产出成串伪 no-unsafe-* error
pnpm run duplication                                       # 不在 hygiene 里；上游两目录并存/挪组的孪生文件会浮出 clone
pnpm run doc-sync                                          # 不在 hygiene 里；gen 产物与侧车重录后的文档门禁
env -u CI pnpm run test                                     # 全量单测；负载下少量 watcher/超时类用例会抖，单独复跑确认为准
git push fork-ssh Alioth                                    # pre-push 钩子会跑 typecheck，lockfile 一致时可通过，不要用 LEFTHOOK=0 绕过
timeout 25 git ls-remote fork refs/heads/Alioth             # 内网镜像只读但会自 GitHub 拉取，约 10 分钟内跟上
```

fork 策略（工具链钉版、推送时机等）由所有者决定：演练完成后按本节顺序直接推，无需逐次确认（2026-12-04 所有者定调）。
```

残余失败判据（2026-12-04 基线，dsh 0.2.3-alpha.3 合并后复核；2026-11-23 alpha.2、2026-11-17 rc.3、2026-10-28 alpha.2 基线的各条继续成立，含 `plugin-manager` GitHub SSH 用例、并行超时抖动类、`generation.spec.ts` zstd 帧、`forge-github` execa 超时击杀、`plugin-market` repository-cache ENOTEMPTY）。0.2.3-alpha.3 新增四条：

- **vitest 5 × `test.each` 快照键**：fork 锁 vitest 5.0.5、上游 vitest 4，`$key` 字符串插值形态不同（vitest 5 的 `formatTitle` 对字符串写死不带引号，无配置可恢复）。上游提交的 `.snap` 键带引号（如 `'docx': a new range…`），本机运行判 obsolete 后补写无引号键（`docx: a new range…`），且**每次全量 `env -u CI pnpm run test` 都会重写**——收尾提交前 `git checkout --` 还原这类运行产物。
- **`pnpm run lint` 已修复（2026-12-04）**：fork 需要 ≥1.82 的 oxlint（@types/react 19 推断），而上游钉死 `1.81.0` 且其下不触发 `no-deprecated`/`no-unsafe-*`/`unbound-method` 这些类型感知规则——同一份代码上游绿、fork 必红。修法＝两层：oxlint 在 package.json 钉死 `1.82.0`（曾用 `^1.82.0`，lockfile 重建时浮动到 1.89.0 引入更多规则行为；钉死后上游 bump 会以一行冲突显式浮出）；对触发点落定点 disable（文件级 header ×2、next-line ×10，全部带安全理由，与 registry.spec/cordis-client-runner 既有惯例一致），app-boot 一处 `as unknown as string` 改单步 `as string`，`verify-no-unknown-casts` 基线随之 `--prune` 退役 1 条。上游未来 bump oxlint 后复跑 lint，复审 disable 是否仍需要。
- **`client-bundle-purity.spec.ts` TMPDIR 敏感**："compiles both spellings…" 用例在 TMPDIR 为 `/var/folders` 符号链接路径时必挂（tsdown 把 bundle 模块 id 规范化为 realpath，期望值用 `os.tmpdir()` 原样字符串比对）；`TMPDIR=/private/tmp env -u CI pnpm exec vitest run scripts/client-bundle-purity.spec.ts` 即 63/63 绿。spec、tsdown、rolldown 三者合并前后逐字一致，非合并回归。
- **vitest 5 × 无类型 `vi.fn()`**：上游测试替身里不带类型参数的 `vi.fn()` 在 vitest 5 下声明发射报 TS2883（vitest 4 可），需给每个补具体回调类型；无法命名时用 `(...args: never[]) => void` 或 `NonNullable<...>`（2026-12-04：office-frame-forwarding 的两个 test helper）。

0.2.3-alpha.4 的四条（2026-12-08 合并后复核，0.2.3-alpha.3 各条继续成立，残余 5 用例 = `plugin-manager` SSH、`generation.spec.ts` zstd、`client-bundle-purity` TMPDIR、`client-bundle-chunk-deps` ×2）：

- **`client-bundle-chunk-deps.client.spec.ts` 两个用例**（"answers a consumer bundle…" / "keeps the implementation in the chunk…"）：require cycle 报错来自 `ClientModuleSystem.materialize`——spec 与 `packages/client/modules/src/client/system.ts` 均自上游逐字一致合并、上游 CI 绿，是 fork 依赖树下 tsdown/rolldown 产出的 chunk 形状差（与 `client-bundle-purity` 同族环境决定论），不修。
- **rename 跟踪会删掉上游"两目录并存"里的旧目录文件**：上游把 ui-conversation 的 InputBar/ContextMeter 复制进新 `input/` 目录而**保留** `skeleton/` 旧版（测试仍引用 skeleton 路径），git 的 rename 检测把上游对旧路径文件的修改映射到新路径并删除旧文件。合并后对可疑包跑 `diff <(git ls-tree -r --name-only origin/master -- <pkg>/src) <(git ls-tree -r --name-only HEAD -- <pkg>/src)` 核对文件集，缺失的直接 `git checkout origin/master --` 恢复（恢复前确认 fork 基线对该文件零改动）。
- **上游大迁移把 fork 增量连锅端走时**（desktop-open→workspace-files、model catalog→settings-controller、fileReferences→seam 自持）：先梳理 fork 相对 merge-base 的增量清单（`git diff $MB HEAD --stat -- <pkg>`），裁决"跟随迁移 + fork 增量迁到新家"还是保留旧位；per-method 部署开关要给新家补 `static Config`（schemastery 的 `z<Config>`，config-catalog 扫描惯例）+ 新错误码登记到该包 types 的 `RemoteErrorDetailsMap` merge + 升级指南（docs/upgrade-guide/v<root-version>/）。
- **hygiene 的上游新门禁会扫到 fork 的跨仓 workspace 与本地脚本**：`verify-typescript-compiler` 沿 pnpm-workspace.yaml 的 globs 扫到 `../dsh-chess` 的 manifest——gate 里过滤 `..` 开头的 pattern（rescope-vendor GENERIC_SKIPS 同精神）；fork 本地脚本里裸 `tsc`/`'tsc'` 字面量（含 spawnStage 的 stage 名）都要改走 `resolveCommandCompiler`+`implementationArgs`；`verify-no-nested-ternary` 的新发现（上游文件移动到新路径）手工迁移 baseline 条目（hash 是结构 hash，路径变 hash 不变），`--prune` 只退役真正消失的。

0.4.1-alpha.1 的六条（2027-01-01 合并后复核，356 提交/4081 文件，rc.1 各条继续成立；残余 = `client-bundle-chunk-deps` ×2、`client-bundle-purity` TMPDIR、`plugin-manager` git 网络族、并行抖动族照旧，新增 `ci-results/results.spec.ts` 的 "packs the first failure of each retried case" ×1——fork 钉 vitest 5.0.5 vs 上游 vitest ^4 的 retry 上报语义差，spec 与 reporter 同上游逐字一致，不修）：

- **cordis 全局弃用 `ctx.plugin`（6e83b26596，委托 `ctx.use`）会双倍放大 spec 合并冲突**：fork 块与上游块的同位置挂载交错后同时留下 `ctx.plugin(x)` 与 `ctx.use(x)` 两行（双重注册运行时炸 `service "x" has been registered`）。收尾三件套：`grep -rn 'ctx\.plugin(' packages/ apps/ scripts/ --include='*.ts*'` 应只剩 `scripts/cordis-core-use.spec.ts`（它钉的就是弃用别名，含自带 no-deprecated 豁免，**不能**盲迁）；`settings-controller` 的 constructor 契约随上游重构（Config 参数整体移除，开关挪进 ModelController 自带 Config），fork 的 config 转发与静态 Config 块一并退役。
- **GENERIC_SKIPS 的 `upstream` 列表语义是「要翻译」而非「要保留」**：`rewriteModules` 对 skip 命中的文件只翻译 `skip.upstream` 内的模块字面量，列表里的 token 会被改写成 scoped 名。要整体原样保留的文件（如 `packages/client/web/tests/seed.client.spec.ts` 刻意断言 pre-rescope `require('cordis')`）必须走 `isRescopeExcluded` 的文件级白名单，不是 GENERIC_SKIPS；别名表类文件（official-bundles `cordis-aliases.ts`，token 全集大）用 `upstream: RENAMES.map(...)` 通配。上游 master 自身的 rescope/postcondition 本窗口也是红的（analyzer.ts 重构后 postcondition 还盯着已不存在的 `!==` 比较）——postcondition 改钉合并树的真实不变量即可。
- **block-merge 脚本（difflib insert/replace 整块搬运）对上游已重构的文件会产生交错行与双函数签名**：policy.spec 的 mounted() 两侧都改、fork describe 整块插入后 old/new 版本并存。经验：对上游已演进的文件不用块搬运，先 `git checkout origin/master --` 再从 fork HEAD 提取**精确行区间**（describe 到下一个顶层 describe）手工放置，边界必须显式（`s[start:]` 会卷走文件其余部分——本轮事故）。块内若依赖 fork 的挂载前提（Memory vs Persisted），给块内定义局部 mount 助手，不要在共享 fixture 上换服务（cordis 拒绝同 ctx 重复注册）。
- **doc 门禁在本机代理环境下需要清代理变量**：`ALL_PROXY=socks5://…`（用户 shell 环境）会让 `dsh acp --help` 以 SOCKS 不支持退出，`verify-cli-help` 连带 doc-sync 红。跑法：`env -u ALL_PROXY -u HTTP_PROXY -u HTTPS_PROXY -u http_proxy -u https_proxy pnpm run doc-sync`。
- **全量测试日志不要经管道 `tail` 落盘**：`pnpm run test 2>&1 | tail -15` 会把失败清单截没（本轮第一遍全量因此拿不到 21 个失败的分布，重跑一遍 18 分钟）。后台跑时直接重定向完整输出再统计。
- **pi 钉版机制第四次生效**：上游 1.11.0 → 1.12.0（patch 换 `@earendil-works__pi-ai@1.12.0.patch`），overrides 版本号直接跟随；dsh-alioth 侧镜像声明的版本键同步跟改。

0.4.0-rc.1 的七条（2026-12-29 合并后复核，874 提交/5218 文件，rc.4 各条继续成立；残余 = `client-bundle-chunk-deps` ×2、`client-bundle-purity` TMPDIR、`plugin-manager` git 网络族 1–9 用例波动、`cold.spec`/`tool-session-list`/`forge panel-revisit` 并行抖动各 ×1 单跑全绿；`typescript-compiler.spec` 全族与 `pack.spec` 必须经 `pnpm run test` 通道跑——绕过 pnpm 直跑 vitest 时 `npm_execpath` 缺失会假挂 7+ 用例）：

- **rename 跟踪的目录级丢失会在上游零改动包上复发**：上游对 ui-sidebar-browser/src 本窗口零改动，但 fork 早期把 `view/`→`browser/`、契约挪 `contract/` 的重组让 git 把上游树错位映射、删掉整个 `view/` 与 `browser/` 的四个上游新文件。文件清单对比必须以 **index**（`git ls-files`，不是 HEAD）对 `git ls-tree origin/master` 按包核对；fork 布局与上游逐字等价或更新时**不必恢复**（本例上游 src 零 diff，fork 副本即真身），恢复反而要把 fork 内容搬回上游路径。
- **fork 搬家目录的退役判据＝纯位置迁移**：fork 的 ui-conversation `input/{InputBar,ContextMeter,control-row-layout}` 与上游 `skeleton/` 对应文件的 diff 只有 import 路径与头注释（23 行）→ 整体退役回上游家并重接 apply.ts 与 spec 的 import；先 `diff <(git show $MB:<上游原路径>) <(git show HEAD:<fork 新路径>)` 量化 fork 独有内容，为零（或仅文案）则上游占优。resume-queue 等"以为是 fork 特性"的断言上游 spec 自己就有，考古前先比对上游侧。
- **PTC 收敛到 scoped-repl（#10295）后顶层 return 是语法错**：上游把自己的 `apps/desktop/tests/ptc-runtime.spec.ts` 也忘了跟（程序用顶层 `return`，scoped-repl 拒绝并有自己的 spec 断言此错误文案）——fork 侧把程序改成尾表达式（`({ ... });`）收口，勿等上游。
- **pi 钉版浮出机制第三年生效**：fork overrides 1.10.0 → 上游 1.11.0 且 patch 换 `@earendil-works__pi-ai@1.11.0.patch`，照 rc.4 条目直接改 overrides 版本号即可。
- **Node 26 改名面随上游新 workflow 扩大**：本窗口新增 `ci-standby.yml`、`build-exe-for-python-sdk.yml`（targets 变成 push/PR 条件表达式——fork spec 的 `toMatchObject({ targets })` 断言要跟改成完整条件串）、approval machine、desktop 发布族等，都带 node-24 拼写。改名 sed 扫全 `.github/workflows/*.yml`（保留 ci.yml 兼容矩阵的 `node: '24.22.3'` floor），且 spec 的 **argv fixture**（`--targets=node24-…`，builder 按 NODE_RANGE 拒收 node24）与 `node-version` 断言都要跟。
- **worktree 合并缺 per-package node_modules**：pre-commit 的 pi-ai provider metadata 钩子在 worktree 里 `ERR_MODULE_NOT_FOUND @earendil-works/pi-ai`——主 checkout 的包级 node_modules 不会被根链接覆盖。定向 `ln -sfn "$MAIN/packages/llm/llm-pi-ai/node_modules" /tmp/wt-merge/packages/llm/llm-pi-ai/node_modules` 即过，不必在 worktree 全量 install。
- **dsh-alioth 下游覆写会在合并中途复发并以类型错显形**：typecheck 报 vendored 类型缺 fork patch 的参数（`subagent-oar` 的 `installation?.({ env })` 报 TS2554 Expected 0 arguments）＝包级链接被重写到 dsh-alioth 的**未打补丁** store（link 时间戳会说话，`readlink packages/experimental/subagent-oar/node_modules/@botiverse/oar`）。`env -u CI pnpm install --force` 重链 + 删 `.vitest-cache`/`.vite-temp`，并在下游仓再次 install 后复查。2026-12-29 一天内复发两次（02:40、03:01，疑似下游侧定时/并行 install），且毒链接不止 oar——react/react-dom/zod/koffi/node-pty/diff 全波及；tsgolint 的全量 lint 对此最敏感（error-typed 级联出 20 个伪 `no-unsafe-*`/`no-unnecessary-type-assertion`，重链后归零）。根治尝试（2026-12-29 dsh-alioth ffcc40c：镜像 harness patchedDependencies + pi 钉版，两边 store 内容一致后覆写退化为等价路径交换）已于 2026-12-31 被下游仓**主动回退**（dsh-alioth 0637ac2「回退 ffcc40c 的 workspace 与 lockfile 镜像使其对齐固定 harness 4b00b0ed」）——dsh-alioth 的架构是 CI 按**固定 harness ref**（harness-boot action 的 pin）检出兄弟仓并据此重生成 lockfile，镜像跟随 harness 移动头会破坏钉版契约。现状＝回到 §3 的 `--force` 重链为唯一运维手段；pin 与 harness HEAD 之间的窗口内，dsh-alioth install 的毒链接内容由 pin 侧 manifest 决定（harness 升 pi 1.12.0 后 pin 侧仍是 1.11.0 时代内容，毒会更明显），下游推进 pin 时自会同步。教训：对活跃兄弟仓做跨仓架构变更前，先看它的 harness-boot pin 契约——镜像方案与其钉版模型冲突。

0.3.0-rc.4 的五条（2026-12-23 合并后复核，rc.1 各条继续成立；残余 = `client-bundle-chunk-deps` ×2、`client-bundle-purity` TMPDIR、`plugin-manager` ×1——zstd 与 plugin-manager 第二用例本轮通过，属基线内并行抖动；另两个新增失败族是 fork 产品文案与上游测试断言的分歧，已把 workspace-browser 与 conversation skeleton 的断言 fork 化）：

- **vitest 5 的 `bench` 是 `it` 上 getter-only 保留名**：fixture 键撞它时整个 spec 文件全部用例挂（`Cannot set property bench of function() … which has only a getter`）。fork 早已把 sessions-service 的 fixture 从 `bench` 改名 `world`（vitest 5 兼容），合并对这类文件取上游侧会把保留名带回来，只在测试阶段暴露。取上游侧 spec 前先 grep 文件里的 `extend<{ bench`，改回 fork 名再提交；`benches` 这类带 s 的局部变量不受影响。
- **modify/delete 型冲突的标记带路径后缀**（`>>>>>>> origin/master:<path>`）：按无路径标记做子串匹配的脚本会把路径尾巴留成独立行——在 CSS 里表现为 lightningcss 的 `Unexpected token Delim('/')`，要等 bundle 阶段才炸。收尾冲突标记扫描必须含 `*.css`，用行首模式 `^<{7}|^={7}$|^>{7}` 而不是裸字符串 grep。
- **constraints 报"no package.json"的目录先验证挪组再删**：rc.2→rc.4 上游把 CUA 全家从 `packages/experimental/` 挪到新组 `packages/computer-use/`（包名不变，manifest 引用全有效），workflow/ralph 线才是真删除（#10511）。`git ls-tree origin/master -- <dir>` 为空才清产物残留；挪位包的 `lib/` 产物目录会留在旧路径绊住 `check-workspace-constraints`，逐轮跑到收敛。
- **上游 solution-only tsconfig 重构吃掉 fork 的 leaf 引用增量**：fork 的 `file-reference` 引用 `api/remote-access`（账户访问控制），上游把该包 tsconfig 重构成 solution 根 + face leaf 后引用丢失，host 编译以 TS6059/TS6307 暴露——把引用补进重构后的 `tsconfig.host.json` leaf。
- **pi 钉版按设计显式浮出**：上游把 pi 家族 bump 到 1.10.0 并换 patch，fork overrides 里的 1.9.0 行在 install 时以 `ERR_PNPM_UNUSED_PATCH` 浮出，直接改版本号跟随即可（机制如 rc.1 所记正常工作）。

0.3.0-rc.1 的五条（2026-12-13 合并后复核，0.2.3-alpha.4 各条继续成立，残余 6 用例与 alpha.4 基线完全一致、零新增 = `plugin-manager` ×2、`generation.spec.ts` zstd、`client-bundle-purity` TMPDIR、`client-bundle-chunk-deps` ×2）：

- **patch 落后于 registry 漂移报 `ERR_PNPM_UNUSED_PATCH`**：上游 lockfile 锁的 `@earendil-works/pi-ai@1.9.0` 在合并数天后被 1.10.0 取代，lockfile 重建按 specifier `^1.9.0` 重新解析漂到 1.10.0，patch 只声明针对 1.9.0。修法＝workspace `overrides` 把 pi 家族钉在上游锁定的精确版本（与 oxlint 钉版同精神，上游 bump 以冲突显式浮出）；本机没有上游依赖的 `minimumReleaseAge` 机制，caret specifier 必漂。
- **上游 0.3 新 inventory gates（`verify-typed-errors`/`verify-cordis-root` 等 baseline-inventory 框架）只在干净树绿**：CI 的 static gates 不先 build；本地 `pnpm run build` 会在 5 个包的 `src/` 落未跟踪 bundle 产物（web-app、host/frontend-static、deepseek-llm-api-extensions、shell-env、llm-replay 的 `*.js|*.d.ts|*.map`），gate 的 `git ls-files --others --exclude-standard` 会扫到并把产物当新发现。build 后跑 hygiene 前先 `git status --porcelain | grep '^??' | grep -E 'src/.*\.(js|d\.ts)'` 清理；`verify-typed-errors` 对 fork 增量（page-feedback 包、sandbox-policy `resolveReadOnlyRoots`、workspace 错误类等）的新指纹框架**没有自动录入命令**，手工加 `scripts/typed-errors.baseline.json` 条目，`--prune` 退役已删除/已挪路径的旧条目。
- **no-nested-ternary 的文件挪路径**：上游两目录并存使 skeleton 副本成为"新文件"，发现的 hash 与 baseline 旧路径条目逐字相同（结构 hash 不随路径变）——复制整段路径键即可，不要改 hash。
- **从上游恢复误删文件时两步走**：除 fork 化文件内容（去掉 fork 已移除的功能面，如 welcome notice），还要核对 fork 的**显式 tsconfig 文件列表**（`apps/web/tsconfig.json` 的 files 段）把恢复的文件加回，否则 TS6307/TS6059 连锁炸掉整个 client 程序。
- **解完冲突必须全仓 grep 冲突标记**：`awk '/^<<<<<<</,/^>>>>>>>/'` 的单块扫描会被 `head` 截断漏掉后续块，残留的孤立 `>>>>>>>` 要等 typecheck/vitest 才暴露；收尾前 `grep -rn '<<<<<<<\|^=======$\|>>>>>>>' --include=<源文件模式>` 应为空。

另两条 0.2.3-alpha.3 经验：判单测失败前先 `build:artifacts`——`document-preview-license-bundle.client.spec.ts` 的 "Unexpected browser dependency" 是包 `lib/` 陈旧产物所致，重建即绿；手工合并 `scripts/ci-workflow.spec.ts` 时上游测试引用 `node-24*` job 名而 fork 的 ci.yml 全部改名 `node-26*`，合并后 `grep -n "node-24" scripts/ci-workflow.spec.ts` 应为空（2026-12-04 修复 Git hooks whitespace 用例两处）。

2026-11-23 基线的存档条目：`experimental/client-ui-forge/tests/review-page.client.spec.tsx` 的 "quotes a comment from the changes tab" 用例——quote 后的 quoted 评论卡（`copy.added` = "Added to chat" 状态行）在本机 React 19.2.8 下不渲染（`useSyncExternalStore` 的 store 刷新在 React 19 的 act 时序下不达 DOM；已实验 `vi.waitFor` 跨轮等待也不出现，非时机问题），src 与测试同上游逐字节一致、上游 CI React 18 绿，随 fork 环境不修。rc.3 基线的其余条目：`timeline` 三个用例（tools 的固定语言规则、reports 的 "无活动。"、panel 的日期格式）是**本机 zh 系统 locale 决定论**——timeline 语言默认 `ui` 跟随 `Intl.DateTimeFormat().resolvedOptions()`，上游 CI en 环境绿，本机必挂（已隔离复现，非合并回归）；`liveshare/tests/owner-credential-horizon.host.spec.ts` 两个用例（WS 注册握手 404 → share 不上线 → horizon 停在 expired）与 `liveshare/tests/shareable-catalog.spec.ts` 两个用例（`require.resolve.paths` 的搜索链不含 `node_modules/.pnpm/node_modules`，`packageRoot` 返回 undefined）均为 Node 26 × vite-node 注入 `require` parent 的行为差异，上游 CI Node 24 全绿、liveshare 代码与上游逐字节一致，不修；`remote-access/tests/account-policy.host.spec.ts`、`ui-sidebar-documentpreview/tests/excel-convert.client.spec.ts`、`ui-shortcuts/tests/editor.client.spec.tsx`（0.2.3-alpha.2 起并入）在全量并行下偶发、单独复跑全过。

下游链接覆盖的补充陷阱：`env -u CI pnpm install --force` 重链后，`node_modules/.vitest-cache`（及 `.vite-temp`）仍缓存指向 `../dsh-alioth` store 的旧模块解析路径，vitest 会继续加载第二个 React（报 "Cannot read properties of null (reading 'useCallback')" 且栈路径在 dsh-alioth 下）——重链后必须连带删除这两个缓存目录再跑测试。
