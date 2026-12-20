# SQLAlchemy 2 与 Alembic：会话、事务、并发冲突与迁移

## 1. 从一张表走到工作单元

准备 Python 3.11 虚拟环境，执行 `python -m pip install sqlalchemy==2.0.38 alembic==1.14.1`。熟悉基本 SQL 即可。目标是认识学习清单条目从创建、编辑到版本升级的全过程。空目录保存 models.py。

```python
from sqlalchemy import String, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

class Base(DeclarativeBase):
    pass

class Item(Base):
    __tablename__ = "item"
    id: Mapped[int] = mapped_column(primary_key=True)
    title: Mapped[str] = mapped_column(String(80), unique=True)
    version: Mapped[int] = mapped_column(default=1)
    __mapper_args__ = {"version_id_col": version}

engine = create_engine("sqlite:///demo.db", echo=True)
Session = sessionmaker(engine)
```

另存 init_demo.py，执行 `python init_demo.py`。首次使用全新的 demo.db。

```python
from models import Base, Item, Session, engine
from sqlalchemy import select
Base.metadata.create_all(engine)
with Session.begin() as s:
    obj = Item(title="SQL")
    s.add(obj)
    print("before", obj.id)
    s.flush()
    print("after", obj.id, s.get(Item, obj.id) is obj)
with Session() as s:
    print(s.scalars(select(Item.title).order_by(Item.id)).all())
```

预期 before None、after 1 True、最后 ['SQL']。Engine 负责方言与连接管理。映射类声明元数据，Mapped 表达属性类型，mapped_column 指定约束。sessionmaker 是工厂，调用后得到独立会话。add 将临时对象置为待写入，flush 按依赖发出 SQL 并取得主键，事务仍可回滚。成功退出 Session.begin 才提交。再次运行同一初始化脚本会触发唯一约束，保留数据库继续下一节，无需重复初始化。

## 2. 身份映射与回滚

同一会话的身份映射以映射类型和主键等识别对象，所以 s.get 能直接返回已存在且未过期的实例。按标题 select 仍需查询数据库。查询前可能自动 flush 待写修改，这就是为什么明明在查询语句上看到异常，真正出错的却是先前 add 的对象。提交后对象默认过期，关闭会话再触发延迟加载可能失败，返回接口前明确读取并转换所需字段。[会话基础](https://docs.sqlalchemy.org/en/20/orm/session_basics.html)

```python
from models import Item, Session
from sqlalchemy.exc import IntegrityError
with Session() as s:
    try:
        s.add(Item(title="SQL"))
        s.flush()
    except IntegrityError:
        s.rollback()
    print(s.get(Item, 1).title)
```

保存 duplicate.py 后执行，预期仍是 SQL。去掉 rollback 会令失败事务无法继续查询。若批量导入允许跳过个别坏行，可用 begin_nested 创建保存点，每行单独捕获，外层统一提交。注意开启保存点可能先刷新其他待写对象，不要把无关修改留在同一会话。

一页有 20 个父对象，逐个访问懒加载子集合可能产生 21 次查询。小型多对一可以考虑 joinedload，集合通常先试 selectinload 分批取子项，避免联接造成父行重复。打开 echo 比较查询数、行数和传输量。

## 3. 两个编辑者怎样检测旧版本

保存 conflict.py。在未改动初始记录的前提下运行。

```python
from models import Item, Session
from sqlalchemy.orm.exc import StaleDataError
with Session() as a, Session() as b:
    x, y = a.get(Item,1), b.get(Item,1)
    x.title = "SQL A"
    a.commit()
    y.title = "SQL B"
    try:
        b.commit()
    except StaleDataError:
        b.rollback()
        print("conflict", b.get(Item,1).title)
```

首次应打印 conflict SQL A。更新大致含 `WHERE id=1 AND version=1`，A 改到版本 2，B 影响零行，ORM 据此报告过期。要重复演练应每次给 A 一个新值，若值未变可能没有 UPDATE。批量 SQL 不一定沿用对象级版本检查，需要自己带版本条件和检查行数。多请求服务每个并发任务独立使用会话，冲突返回当前版本并要求合并，避免无条件覆盖。

## 4. 用迁移历史替代启动时建表

另用空库 migration.db，保留 demo.db。create_all 不负责修改已有列。执行 `alembic init migrations`，在 alembic.ini 将 sqlalchemy.url 设为 `sqlite:///migration.db`，将 migrations/env.py 的 target_metadata 替换为下面两行。

```python
from models import Base
target_metadata = Base.metadata
```

```bash
alembic revision --autogenerate -m initial
alembic upgrade head
alembic current
```

检查第一个脚本的 upgrade 包含建表，downgrade 会删表，因此不能在有重要数据的环境试验该回退。给 Item 加 `note: Mapped[str | None] = mapped_column(String(100))`。再次生成 `alembic revision --autogenerate -m add_note`，阅读脚本，确认只加可空列，再 upgrade head，运行 `alembic check`。应无待生成变更。

自动生成比较数据库与元数据，重命名可能被识别为删列加列，需手工审阅。[迁移比较边界](https://alembic.sqlalchemy.org/en/latest/autogenerate.html)。上线时先兼容旧代码，分批回填后再收紧非空约束。验收用含旧记录的副本执行升级，核对行数、主键、旧字段及新版本读写。回退优先恢复兼容应用，删列前先导出新增数据。进一步接入 [FastAPI](/study/fastapi-guide/)。
