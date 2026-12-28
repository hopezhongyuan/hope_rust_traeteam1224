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
--    NOREPLICATION / NOBYPASSRLS / INHERIT / CONNECTION LIMIT -1 / 无 VALID UNTIL / 无角色设置），
--    显式 PASSWORD NULL（rolpassword 为 NULL）。
--    口令只能由部署侧从受控密钥服务注入（scram-sha-256），本迁移与仓库不含任何口令；
--    pg_hba 不得对 mall_app 使用 trust，且 mall_app 的 scram 规则必须排在所有 all 规则之前。
-- 2) 建立 7 条成员关系：7 个业务角色 → mall_app，选项统一为
--    admin_option=false、inherit_option=false、set_option=true。
--    - SET TRUE（必需）：应用在事务内 SET LOCAL ROLE <业务角色> 后 current_user 即该业务角色，
--      TO <业务角色> 的 RLS 策略与表/列授权按该角色生效；未 SET ROLE 时 mall_app 自身没有任何
--      mall 权限，误用即 permission denied（fail-closed）。业务侧必须按已认证身份固定映射角色。
--    - INHERIT FALSE（必需）：若为 TRUE，mall_app 不 SET ROLE 即同时取得 7 个角色的权限并集，
--      且所有 TO <业务角色> 的策略取并集——其中 mall_command 的 coordinated 策略 USING(true)
--      会让 70 张表全部行可见，RLS 形同虚设（PG 17.12 实测）。故必须 FALSE。
--    - ADMIN FALSE：应用连接角色不得把业务角色再授予他人。
-- 3) mall_app 不直接获得任何 mall 对象权限（无 USAGE / SELECT / …），权限只能经 SET ROLE 取得。
--
-- fail-closed（Security-01 H-01 / M-01 / L-01 整改）：
-- A) mall_app 已存在时逐项校验，任何一项不符立即 RAISE EXCEPTION（整事务回滚、不写版本行）：
--    rolcanlogin=true；rolsuper / rolbypassrls / rolcreaterole / rolcreatedb / rolreplication 全 false；
--    rolinherit=true；rolconnlimit=-1；rolvaliduntil IS NULL；角色设置（含按库设置）为空；
--    rolpassword IS NULL。口令只有 pg_authid 可读，因此预存在角色必须由能读取 pg_authid 的
--    执行者（超级用户）校验，否则直接失败——绝不向无法证明干净的角色发放业务角色。
-- 0) 会话身份必须与真实认证者绑定（Security-01 实测）：执行者身份一律以 `session_user` 为准；
--    `current_user <> session_user`（SET ROLE / 启动参数 `-c role=…`）的会话一律拒绝；
--    `current_setting('role')` 必须为 `none`（或等于认证角色）；并且 `pg_stat_activity.usename`
--    （连接认证用户，不随 `SET SESSION AUTHORIZATION` 变化）必须等于 `session_user`——SA 切换会同时
--    改写 `session_user` 与 `current_user`，只有该列仍记录真实认证者。迁移器侧在建立任何连接之前
--    检测到环境变量 `PGOPTIONS` 即拒绝（不建连、零变更），并在建连后校验同一条件；
--    版本行 `applied_by` 取 `session_user`。
-- B) 以 mall_app 为 roleid 的成员关系（谁持有 mall_app）：只允许 PostgreSQL 在 CREATE ROLE 时自动授予
--    创建者的那一行，且必须精确为 member=本次迁移的认证执行者（session_user）、grantor=初始超级用户（OID 10）、
--    admin_option=true、inherit_option=false、set_option=false，并且**认证执行者不得是初始超级用户**
--    （初始超管执行 CREATE ROLE 产生 0 条持有者行，因此其执行时任何持有者行——包括显式自授的 t/f/f——
--    都必须拒绝，QA-01 D-01）；外部 CREATEROLE 抢注并持 ADMIN、任何其它持有者同样一律失败。
-- C) 以 mall_app 为 member 的成员关系：授予前先校验既有行必须已符合
--    （role 属于 7 个业务角色、admin=false、inherit=false、set=true；grantor 为本次迁移的认证执行者或
--    初始超级用户 OID 10——PG 17 实测：超级用户在无 ADMIN option 时授予，记录的 grantor 是初始超级用户；
--    非超级用户持 ADMIN option 时记录执行者本人），多余行、其它 grantor 的残留行（PG 权限取并集）、
--    选项不符一律失败；授予后断言恰好 7 条且全部符合，并断言 rolpassword IS NULL
--    （执行者不可读 pg_authid 时要求本次运行确实创建了角色）。
-- 4) 幂等：角色不存在才创建；GRANT 重复执行只更新既有行的选项（同一 grantor），不产生重复行；
--    任何被篡改的状态不再"修复"而是失败回滚。
-- 5) 本文件不含事务语句（迁移器按版本包裹事务并在同一事务写入版本行），也不引用迁移锁函数。

DO $app_role$
DECLARE
  v_oid oid;
  v_executor oid;
  v_bootstrap oid := 10; -- PostgreSQL 初始超级用户固定 OID 10
  v_created boolean := false;
  v_can_read_authid boolean;
  v_authenticated text;
  v_bad text;
  v_row record;
  v_total bigint;
  v_expected bigint;
BEGIN
  -- 连接认证用户必须等于 session_user：`SET SESSION AUTHORIZATION` 会同时改写 session_user 与
  -- current_user（下方的 current_user / role 守卫因此无法发现），而 pg_stat_activity.usename
  -- 记录的是连接认证用户，不随 SA 切换变化；非超级用户读取自己这一行不需要额外权限。
  SELECT usename::text INTO v_authenticated
    FROM pg_catalog.pg_stat_activity
   WHERE pid = pg_catalog.pg_backend_pid();
  IF v_authenticated IS DISTINCT FROM session_user::text THEN
    RAISE EXCEPTION 'refusing to run 0002: connection authenticated as % but session_user is %; '
                    'SET SESSION AUTHORIZATION is not allowed',
                    coalesce(v_authenticated, '<null>'), session_user;
  END IF;

  -- 会话身份必须与真实认证者绑定（Security-01 实测：PGOPTIONS='-c role=lowpriv' 会让 current_user
  -- 变成外部预建者，从而把它的自动行当成"执行者自动行"放行；SET ROLE 同理）。
  IF current_user <> session_user THEN
    RAISE EXCEPTION 'refusing to run 0002: current_user (%) differs from session_user (%); role '
                    'switching (SET ROLE / SET SESSION AUTHORIZATION / startup options -c role=…) '
                    'is not allowed', current_user, session_user;
  END IF;
  IF pg_catalog.current_setting('role') <> 'none'
     AND pg_catalog.current_setting('role') <> session_user::text THEN
    RAISE EXCEPTION 'refusing to run 0002: session role is set to % (must be none or the '
                    'authenticated role %)', pg_catalog.current_setting('role'), session_user;
  END IF;

  SELECT oid INTO v_oid FROM pg_catalog.pg_roles WHERE rolname = 'mall_app';
  SELECT oid INTO v_executor FROM pg_catalog.pg_roles WHERE rolname = session_user;

  IF v_oid IS NULL THEN
    CREATE ROLE mall_app LOGIN PASSWORD NULL NOSUPERUSER NOCREATEDB NOCREATEROLE
      NOREPLICATION NOBYPASSRLS INHERIT CONNECTION LIMIT -1;
    v_created := true;
    SELECT oid INTO v_oid FROM pg_catalog.pg_roles WHERE rolname = 'mall_app';
  ELSE
    -- A) 预存在角色：fail-closed 逐项校验。
    v_can_read_authid :=
      pg_catalog.has_table_privilege(current_user, 'pg_catalog.pg_authid'::regclass, 'SELECT');
    IF NOT v_can_read_authid THEN
      RAISE EXCEPTION 'refusing to adopt pre-existing role "mall_app": executor % cannot read '
                      'pg_catalog.pg_authid, so its password cannot be verified', current_user;
    END IF;

    SELECT CASE
             WHEN NOT rolcanlogin THEN 'rolcanlogin=' || CASE WHEN rolcanlogin THEN 't' ELSE 'f' END
             WHEN rolsuper THEN 'rolsuper=' || CASE WHEN rolsuper THEN 't' ELSE 'f' END
             WHEN rolbypassrls THEN 'rolbypassrls=' || CASE WHEN rolbypassrls THEN 't' ELSE 'f' END
             WHEN rolcreaterole THEN 'rolcreaterole=' || CASE WHEN rolcreaterole THEN 't' ELSE 'f' END
             WHEN rolcreatedb THEN 'rolcreatedb=' || CASE WHEN rolcreatedb THEN 't' ELSE 'f' END
             WHEN rolreplication THEN 'rolreplication=' || CASE WHEN rolreplication THEN 't' ELSE 'f' END
             WHEN NOT rolinherit THEN 'rolinherit=' || CASE WHEN rolinherit THEN 't' ELSE 'f' END
             WHEN rolconnlimit <> -1 THEN 'rolconnlimit=' || rolconnlimit::text
             WHEN rolvaliduntil IS NOT NULL THEN 'rolvaliduntil IS NOT NULL'
             ELSE NULL
           END
      INTO v_bad
      FROM pg_catalog.pg_roles
     WHERE rolname = 'mall_app';
    IF v_bad IS NOT NULL THEN
      RAISE EXCEPTION 'refusing to adopt pre-existing role "mall_app": attribute deviates from the '
                      '0002 baseline (%)', v_bad;
    END IF;

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_db_role_setting WHERE setrole = v_oid) THEN
      RAISE EXCEPTION 'refusing to adopt pre-existing role "mall_app": role settings (rolconfig) '
                      'are not empty';
    END IF;

    IF EXISTS (SELECT 1 FROM pg_catalog.pg_authid WHERE oid = v_oid AND rolpassword IS NOT NULL) THEN
      RAISE EXCEPTION 'refusing to adopt pre-existing role "mall_app": a password is already set; '
                      '0002 requires rolpassword IS NULL';
    END IF;
  END IF;

  -- B) 谁持有 mall_app（roleid = mall_app）：只允许 PG 在 CREATE ROLE 时自动授予创建者的那一行，
  --    且仅当本次迁移执行者不是初始超级用户（初始超管执行 CREATE ROLE 产生 0 条持有者行，故其执行时
  --    不得放行任何持有者行，包括显式自授的 t/f/f 形态——QA-01 D-01）。
  FOR v_row IN
    SELECT mr.rolname AS member_name,
           gor.rolname AS grantor_name,
           am.member AS member_oid,
           am.grantor AS grantor_oid,
           am.admin_option,
           am.inherit_option,
           am.set_option
      FROM pg_catalog.pg_auth_members am
      JOIN pg_catalog.pg_roles mr ON mr.oid = am.member
      JOIN pg_catalog.pg_roles gor ON gor.oid = am.grantor
     WHERE am.roleid = v_oid
  LOOP
    IF v_executor <> v_bootstrap
       AND v_row.member_oid = v_executor
       AND v_row.grantor_oid = v_bootstrap
       AND v_row.admin_option
       AND NOT v_row.inherit_option
       AND NOT v_row.set_option THEN
      CONTINUE;
    END IF;
    RAISE EXCEPTION 'refusing to grant mall business roles to "mall_app": role % holds membership '
                    'in mall_app (grantor=%, admin_option=%, inherit_option=%, set_option=%)',
                    v_row.member_name, v_row.grantor_name, v_row.admin_option,
                    v_row.inherit_option, v_row.set_option;
  END LOOP;

  -- C) mall_app 已持有的成员关系（member = mall_app）：既有行必须已符合预期，否则先失败再授予。
  FOR v_row IN
    SELECT gr.rolname AS role_name,
           gor.rolname AS grantor_name,
           am.grantor AS grantor_oid,
           am.admin_option,
           am.inherit_option,
           am.set_option
      FROM pg_catalog.pg_auth_members am
      JOIN pg_catalog.pg_roles gr ON gr.oid = am.roleid
      JOIN pg_catalog.pg_roles mr ON mr.oid = am.member
      JOIN pg_catalog.pg_roles gor ON gor.oid = am.grantor
     WHERE mr.rolname = 'mall_app'
  LOOP
    IF v_row.grantor_oid NOT IN (v_executor, v_bootstrap)
       OR v_row.admin_option
       OR v_row.inherit_option
       OR NOT v_row.set_option
       OR v_row.role_name NOT IN ('mall_admin', 'mall_buyer', 'mall_callback', 'mall_command',
                                  'mall_finance', 'mall_jobs', 'mall_supplier') THEN
      RAISE EXCEPTION 'refusing to continue: mall_app already holds a non-conforming membership '
                      '% -> mall_app (grantor=%, admin_option=%, inherit_option=%, set_option=%)',
                      v_row.role_name, v_row.grantor_name, v_row.admin_option,
                      v_row.inherit_option, v_row.set_option;
    END IF;
  END LOOP;

  GRANT mall_admin TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
  GRANT mall_buyer TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
  GRANT mall_callback TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
  GRANT mall_command TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
  GRANT mall_finance TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
  GRANT mall_jobs TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;
  GRANT mall_supplier TO mall_app WITH ADMIN FALSE, INHERIT FALSE, SET TRUE;

  -- 末尾断言：成员关系恰好 7 条且逐条符合；口令必须为空。
  SELECT count(*) INTO v_total
    FROM pg_catalog.pg_auth_members am
    JOIN pg_catalog.pg_roles mr ON mr.oid = am.member
   WHERE mr.rolname = 'mall_app';
  IF v_total <> 7 THEN
    RAISE EXCEPTION 'assertion failed: mall_app must hold exactly 7 role memberships, found %', v_total;
  END IF;

  SELECT count(*) INTO v_expected
    FROM pg_catalog.pg_auth_members am
    JOIN pg_catalog.pg_roles gr ON gr.oid = am.roleid
    JOIN pg_catalog.pg_roles mr ON mr.oid = am.member
   WHERE mr.rolname = 'mall_app'
     AND am.grantor IN (v_executor, v_bootstrap)
     AND NOT am.admin_option
     AND NOT am.inherit_option
     AND am.set_option
     AND gr.rolname IN ('mall_admin', 'mall_buyer', 'mall_callback', 'mall_command',
                        'mall_finance', 'mall_jobs', 'mall_supplier');
  IF v_expected <> 7 THEN
    RAISE EXCEPTION 'assertion failed: mall_app memberships must be exactly the 7 business roles '
                    'with admin=false/inherit=false/set=true granted by % or the initial superuser, found %',
                    session_user, v_expected;
  END IF;

  v_can_read_authid :=
    pg_catalog.has_table_privilege(current_user, 'pg_catalog.pg_authid'::regclass, 'SELECT');
  IF v_can_read_authid THEN
    IF EXISTS (SELECT 1 FROM pg_catalog.pg_authid WHERE oid = v_oid AND rolpassword IS NOT NULL) THEN
      RAISE EXCEPTION 'assertion failed: mall_app must not have a password after 0002';
    END IF;
  ELSIF NOT v_created THEN
    RAISE EXCEPTION 'refusing to adopt pre-existing role "mall_app": executor % cannot read '
                    'pg_catalog.pg_authid', current_user;
  END IF;
END
$app_role$;
