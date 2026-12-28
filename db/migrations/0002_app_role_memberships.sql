-- 0002_app_role_memberships.sql · I1-02（Q-01）应用连接角色与成员关系
-- 写入人：DBA-01；独立复核与安全/QA 签核由他人对同一 SHA 执行，禁止自审。
-- 编号：0002（迁移号由 DBA-01 统一分配，只追加、不复用、不跳号）；承接 0001_baseline_v1_3.sql。
--
-- 背景：0001 创建 7 个 NOLOGIN 业务角色（mall_buyer / mall_supplier / mall_admin /
--       mall_finance / mall_jobs / mall_callback / mall_command），并按角色建立 RLS 策略与
--       表/列授权，但没有任何可登录且能进入这些角色的连接角色：PostgreSQL 17 在 CREATE ROLE
--       时授予创建者的自动成员关系是 inherit_option=false、set_option=false，连接角色既不能
--       继承权限也无法 SET ROLE，应用因此无法让 RLS 按业务角色生效。
--
-- 设计决定：
-- 1) 连接角色由本迁移创建，不依赖部署侧提供角色（否则 mall verify 的目录基线无法确定）：
--    mall_app 为 LOGIN 角色，属性最小化（NOSUPERUSER / NOCREATEDB / NOCREATEROLE /
--    NOREPLICATION / NOBYPASSRLS），不设口令（rolpassword 为 NULL）。
--    口令只能由部署侧从受控密钥服务注入（scram-sha-256），本迁移与仓库不含任何口令；
--    pg_hba 不得对 mall_app 使用 trust。
-- 2) 建立 7 条成员关系：7 个业务角色 → mall_app，选项统一为
--    admin_option=false、inherit_option=false、set_option=true。
--    - SET TRUE（必需）：应用在事务内 SET LOCAL ROLE <业务角色> 后 current_user 即该业务角色，
--      TO <业务角色> 的 RLS 策略与表/列授权按该角色生效；未 SET ROLE 时 mall_app 自身没有任何
--      mall 权限，误用即 permission denied（fail-closed）。
--    - INHERIT FALSE（必需）：若为 TRUE，mall_app 不 SET ROLE 即同时取得 7 个角色的权限并集，
--      且所有 TO <业务角色> 的策略取并集——其中 mall_command 的 coordinated 策略 USING(true)
--      会让 70 张表全部行可见，RLS 形同虚设（PG 17.12 实测）。故必须 FALSE。
--    - ADMIN FALSE：应用连接角色不得把业务角色再授予他人。
-- 3) mall_app 不直接获得任何 mall 对象权限（无 USAGE / SELECT / …），权限只能经 SET ROLE 取得；
--    角色自身的 CONNLIMIT / VALID UNTIL 保持默认（-1 / 空），改动需走 DBA 与目录基线变更。
-- 4) 幂等：角色不存在才创建；已存在则校验安全属性（必须 LOGIN 且非 SUPERUSER / BYPASSRLS /
--    CREATEROLE / CREATEDB / REPLICATION），不符立即失败，绝不向越权角色发放业务角色成员关系；
--    GRANT 重复执行只更新既有成员关系的选项（PG 17 实测收敛回 false/false/true），不产生重复行。
-- 5) 本文件不含事务语句（迁移器按版本包裹事务并在同一事务写入版本行），也不引用迁移锁函数。

DO $app_role$
DECLARE
  v_can_login boolean;
  v_super boolean;
  v_bypass boolean;
  v_createrole boolean;
  v_createdb boolean;
  v_replication boolean;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'mall_app') THEN
    CREATE ROLE mall_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
  ELSE
    SELECT rolcanlogin, rolsuper, rolbypassrls, rolcreaterole, rolcreatedb, rolreplication
      INTO v_can_login, v_super, v_bypass, v_createrole, v_createdb, v_replication
      FROM pg_catalog.pg_roles
     WHERE rolname = 'mall_app';
    IF NOT v_can_login OR v_super OR v_bypass OR v_createrole OR v_createdb OR v_replication THEN
      RAISE EXCEPTION 'refusing to grant mall business roles to unexpected role "mall_app": '
                      'expected LOGIN without SUPERUSER/BYPASSRLS/CREATEROLE/CREATEDB/REPLICATION';
    END IF;
  END IF;
END
$app_role$;

GRANT mall_admin TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT mall_buyer TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT mall_callback TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT mall_command TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT mall_finance TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT mall_jobs TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
GRANT mall_supplier TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
