# P1.2 笔类实物审核试验

草案版本 `draft-20261123-p1.2`，待人工批准。样本包括 12 个原厂实物和 10 组人工编写的证据对照，以及从现有 SQLite 读取的 119 个 Spec 版本。本次是对规则的试验，覆盖同款、不同款、不同类型与待查证。

## 逐项审查

| 对象 | 实物证据与判断 | 建议与待审事项 |
| --- | --- | --- |
| **圆珠笔 C059、中性笔 C060** | 两边都有按动、拔帽与旋转收放。传统圆珠和凝胶圆珠均以滚珠转移墨水，墨水差别本身不足以单开一个建模队列。按动对和旋转对的内部结构与外形证据仍不足。拔帽样例中，BIC 的透明六棱笔身与 Pilot 带挂孔的帽有可辨的设计差异。 | 建议审核是否共用一个滚珠笔物品类型，并以墨水、俗称作检索属性。使用「滚珠笔」候选名称时，须先定与走珠笔 C061 的边界，以及圆珠笔狭义用法。C059、C060、C061 在当前口径各有 0 条资产，迁移仍涉及旧类和 Q 连续性。 |
| **签字笔** | Pentel Sign Pen 有卡扣帽与纤维尖，可签字；同系列 Brush Sign Pen 采用刷形尖。拔帽型 Pilot 凝胶圆珠笔使用滚珠尖。商品词和常见用途覆盖不同笔尖和供墨结构。 | 当前 SQLite 无同名分类。建议先作检索称谓或用途属性，具体实物按笔尖与供墨方式归入已审定的类型。是否应设稳定的纤维笔尖类型，要补查中文用法及与记号笔、水彩笔的交集。 |
| **铅笔 C063、C064** | Noris 120 以削尖木壳露出固定石墨芯。Tombow MONO graph grip 有摇动出芯、滑夹锁止及旋转橡皮，产生不同零件和运动。原库四份固定芯 Spec 中，六棱封尾与金属箍橡皮尾有不同尾部几何与可擦除姿态；扁六棱和粗三角也可比较截面和握持。 | 建议保留固定芯与自动铅笔之间可追溯的区分，审核其正式粒度。自动铅笔现有 1 条资产、0 份 Spec。彩色铅笔 C065 待证实实芯及用途边界，勿按单个颜色派工。 |
| **毛笔 C070** | 呉竹双珠有硬竹杆与较软的羊毛等毛束，主要书写动作由毛束承担。保护帽也出现在此实物上，拔帽动作和其他笔共享。 | 毛束蘸墨书写提供可辨物品身份。交付范围需独立审定。在明确柔性书写是否为必要仿真动作之前保留待查，不能宣称模拟毛束弯曲。当前 0 条资产、0 份 Spec。 |
| **蜡笔 C072** | Crayola 多色组合由纸包蜡条构成，以蜡材本体接触表面着色。与木壳包芯石墨铅笔相比，物件构成和耗材关系不同。 | 建议作为独立物品类型候选保留。同系列换色作为属性，写画时的材料磨耗不计入已实现的刚体交互。当前 0 条资产、0 份 Spec。 |

## 样本如何支持判断

| 机构 | 圆珠笔样例 | 中性笔样例 | 两侧对照 |
| --- | --- | --- | --- |
| 按动 | [Pentel RSVP Super RT](https://www.pentel.com/products/pentel-rsvp-super-rt-ballpoint-pen-assorted-ink) | [Pentel EnerGel RTX](https://www.pentel.com/products/energel-rtx-gel-pen) | 待补尺寸和内部结构，先列为跨类候选 |
| 拔帽 | [BIC Cristal](https://mediabic.bic.com/image/upload/v1718724748/BIC_LIVRE_GB_US_Pa_P_a97512712b.pdf) | [Pilot Hi-Tec-C Maica](https://www.pilot.co.jp/press_release/2013/01/18/hitec_c.html) | 可辨外形，按同一滚珠笔类型试验时可列不同款候选 |
| 旋转 | [Cross Classic Century](https://uk.cross.com/collections/writing-instruments/products/at0082-77) | [Pentel EnerGel Style](https://www.pentel.com/products/energel-style-gel-pen-0-7mm-medium-line-assorted-barrels-black-ink-gift-box) | 机制名字相近，仍需实物资料对照内部件 |

Pilot 同型号同笔尖规格只换墨色作为同款样例。Pentel 纤维尖和 Pilot 滚珠尖都能拔帽，笔尖和供墨结构能区分这两个实物。刷形尖与传统毛笔之间则需要软尖和供墨证据。[Pentel 纤维尖](https://www.pentel.com/products/sign-pen) · [Pentel 刷形尖](https://www.pentel.com/products/sign-pen%C2%AE-brush-tip-ink-pens) · [Pilot 原厂型号表](https://www.pilot.co.jp/press_release/2013/01/18/hitec_c.html)

固定芯、自动出芯、毛束和固体蜡材分别由下列实物资料支撑。数据库里的六棱木杆、橡皮尾、扁六棱、粗三角记录可在特征文件按 `pencil_` 查找原文定位。[STAEDTLER Noris 120](https://www.staedtler.com/intl/en/products/pencils-and-accessories/graphite-pencils/noris-120-graphite-pencil-120-sbk3p2/) · [Tombow MONO graph grip](https://tombow.com/en/products/monograph_grip/) · [呉竹 太筆 双珠](https://order.kuretake.co.jp/products/detail/2365) · [Crayola 蜡笔](https://www.crayola.com/products/classpacks-and-bulk/bulk-24-box-classpack-of-24-crayons-523036)

## 分类调整审批清单

1. 圆珠笔和中性笔是否共用一个正式物品类型。先定走珠笔的范围、主名称与各墨水属性，列明历史分类和 Q 重定向。当前缺少可确证的同款实物对，勿批量归并 Spec。
2. 「签字笔」是否统一作检索词或用途标签。若提出纤维笔尖类型，提供独立定义、交叉样本和反例，再审是否需要新类型。
3. 固定芯、自动铅笔的正式层级与彩色铅笔边界。四条固定芯 Spec 都保留各自历史版本。
4. 毛笔的柔性关键交互是否满足项目范围。蜡笔的类型建议及可交付的刚体交互可另外审批。

## 数据与操作

`spec-features.jsonl` 每行对应一个精确 Spec 版本，记录资产、分类、批次、SHA-256、五类可比较特征和来源。关键词标签是原文提及项，审查时需结合肯定、否定和状态语境。来源保留历史核验或未核验状态。12 个试验产品的原厂事实跟随 `pen-trial.json` 保存。

119 份版本均有几何、交互和来源线索；机构、可动部件和显著视觉尚缺自动提取线索的分别为 78、89、55 份。这些计数反映待人工查阅的字段。16 条无 Spec 资产列在试验 JSON 中。119 个正文哈希均与 SQLite 登记一致。

- [机器规则](../../../../docs/review_policy_p1_2.yaml)
- [可读规则](../../../../docs/REVIEW_POLICY_人话版.md)
- [10 组对照与盘点 JSON](pen-trial.json)
- [119 份 Spec 的候选特征](spec-features.jsonl)
- [Chrome 分类工作台截图](workbench-category.png)

```powershell
node asset_catalog/build-pen-review.mjs
node --test (Get-ChildItem asset_catalog/tests -Filter '*.test.mjs').FullName
node asset_catalog/review-workbench.mjs --port 8787
```
