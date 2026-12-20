# 数据库设计与建模：从业务规则到订单表演进

## 1. 从一张收据识别实体

只要求会 SELECT。用 MySQL 8 的空练习库，每次练习新建独立库。客户 7 购买两本书，第一本两册，每册 3000 分，第二本一册 4500 分。同一本书明天会调价，昨天的发票不能变。先写出不变量，再建表、试算、做迁移。

一行到底代表什么叫粒度。订单号决定客户和下单时间，却不能唯一确定书号。订单行由订单号与行号共同定位，行号允许同一本书按不同优惠分开。商品现价属于商品，成交单价属于行。订单和商品的多对多关系用订单行拆成两个一对多。若把书号拼成逗号列表，数据库难以逐项执行外键检查，查询购买数量必须先解析字符串。

练习把收货地址加进模型。地址簿是可变模板，订单需要下单时的收货快照，二者允许不同。先决定哪些字段有历史语义，再谈是否重复。

## 2. 将函数依赖落实为表与约束

第一范式要求按查询语义把每列作为一个值处理。第二范式排除非主属性对候选键一部分的依赖。若把买家放在行表，买家只依赖订单号，每行都要同步修改。第三范式进一步处理非键属性之间的传递依赖，例如把商家联系方式从商品记录中分离到商家表。规范化减少更新异常，不能用它抹掉历史快照。

```sql
CREATE TABLE product(
  id BIGINT PRIMARY KEY, name VARCHAR(80) NOT NULL,
  current_cents INT NOT NULL CHECK(current_cents>=0)
) ENGINE=InnoDB;
CREATE TABLE orders(
  id BIGINT PRIMARY KEY, buyer BIGINT NOT NULL, request_id VARCHAR(80) NOT NULL,
  created_at DATETIME(6) NOT NULL,
  UNIQUE KEY uq_req(buyer,request_id),
  KEY ix_page(buyer,created_at,id)
) ENGINE=InnoDB;
CREATE TABLE order_line(
  order_id BIGINT, line_no INT, product_id BIGINT NOT NULL,
  qty INT NOT NULL CHECK(qty>0), cents INT NOT NULL CHECK(cents>=0),
  PRIMARY KEY(order_id,line_no),
  FOREIGN KEY(order_id) REFERENCES orders(id),
  FOREIGN KEY(product_id) REFERENCES product(id)
) ENGINE=InnoDB;
INSERT INTO product VALUES(1,'A',3000),(2,'B',4500);
START TRANSACTION;
INSERT INTO orders VALUES(10,7,'r1',NOW(6));
INSERT INTO order_line VALUES(10,1,1,2,3000),(10,2,2,1,4500);
COMMIT;
```

使用实际执行 CHECK 约束的 MySQL 8.0.16+。尝试新增指向订单 99 的行应触发外键错误，重复提交买家 7 的 r1 则触发唯一键冲突。若请求号区分大小写，选择二进制比较规则或 VARBINARY，不能默认所有排序规则都区分大小写。生产写入遇到任一步失败，应用应显式回滚整个事务。

## 3. 读模型、索引与历史金额

```sql
UPDATE product SET current_cents=3500 WHERE id=1;
SELECT order_id,SUM(qty*cents) AS paid,
       SUM(qty*current_cents) AS today
FROM order_line JOIN product ON product.id=product_id GROUP BY order_id;
EXPLAIN SELECT id,created_at FROM orders
WHERE buyer=7 ORDER BY created_at DESC,id DESC LIMIT 20;
```

预期 paid=10500，today=11500。丢失订单行快照后无法从现价恢复成交额。金额统一单位，跨币种报表还需币种和汇率时点。多张一对多表一起 JOIN 会把两项商品和两笔退款展开为四行，金额翻倍。先分别以订单号聚合，再关联两份小计。用 DISTINCT 金额会误删真实的同价行。

InnoDB 主键组织行，订单行的复合主键让同单明细相邻。二级索引先按 buyer 划范围，同一买家的时间和编号构成稳定顺序。下一页传末行时间 t 和编号 i，追加 `created_at < t OR (created_at=t AND id<i)`，整个条件用括号包住再与 buyer 相与。小表全扫合理，放大样本后再比较扫描行数。每个额外索引都要求写入时维护。

## 4. 给在用的订单系统增加总额

总额是可推导数据，先测实时聚合是否足够快。确需冗余时，先新增可空列，NULL 表示尚未完成回填，不能用零混淆免费订单。新写路径在同一事务更新订单行和总额。旧数据按主键小批回填，带版本条件或在写入前重读，避免覆盖刚提交的新值。全量核对通过后再切换读路径。

```sql
ALTER TABLE orders ADD COLUMN total_cents BIGINT NULL;
UPDATE orders o JOIN (
 SELECT order_id,SUM(qty*cents) n FROM order_line GROUP BY order_id
) s ON s.order_id=o.id SET o.total_cents=s.n WHERE o.total_cents IS NULL;
SELECT o.id FROM orders o LEFT JOIN order_line l ON o.id=l.order_id
GROUP BY o.id,o.total_cents
HAVING o.total_cents IS NULL OR o.total_cents<>COALESCE(SUM(l.qty*l.cents),0);
```

这是无并发的练习版本，预期差异为空。把 total_cents 改成 1 再验应报告 10。若存在空草稿，要明确允许 0 还是拒绝完成。生产表 ALTER 前评估元数据锁、磁盘和复制延迟，DDL 不能依赖普通事务回滚。回退先恢复旧读路径，保留新列排查。下一步结合 [MySQL 执行计划](/study/mysql-engine/) 和 [映射层](/study/mybatis-plus/)。
