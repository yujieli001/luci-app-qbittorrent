#!/bin/sh
# 由 rpcd 的 file.exec 调用（授权见 ../../rpcd/acl.d/luci-app-qbittorrent.json），
# 输出 qBittorrent WebUI 的实际访问参数，供 luci-app-qbittorrent 的 JS 解析。
#
# 为什么不把配置文件路径直接写进 rpcd 的 ACL：WebUI 的端口和 HTTPS 开关存在
# qBittorrent 自己的配置文件里（WebUI "选项 -> WebUI" 修改），而文件位置由 UCI 的
# profile_dir 决定、可以在 LuCI 里改。ACL 只能放通固定路径，profile_dir 一旦不是
# 默认值就会被拒（rpcd 还会用 realpath 二次鉴权，软链接同样绕不过去），JS 侧只能
# 静默回落到默认端口。所以在这里现场取路径，ACL 只放通本脚本的 exec。
#
# 输出字段（JS 按行匹配，勿改名）：
#   port=<端口>       读不到配置时不输出该行
#   https=true|false

# 按 section 类型取，不写死 section 名：软件包的缺省配置是命名 section
# （config qbittorrent 'config'），但老配置里存在匿名 section（config qbittorrent），
# 用 qbittorrent.config.profile_dir 取后者会得到 "Entry not found"。
profile_dir=$(uci -q get "qbittorrent.@qbittorrent[-1].profile_dir")
[ -n "$profile_dir" ] || profile_dir=/etc/qbittorrent

conf="$profile_dir/qBittorrent/config/qBittorrent.conf"
[ -r "$conf" ] || exit 0

awk '
/^\[/ { section = $0; next }
section == "[WebUI]" {
	if ($0 ~ /^Port=[0-9]+$/)                  { split($0, a, "="); new_port = a[2] }
	if ($0 ~ /^HTTPS[\\]Enabled=true$/)          new_https = "true"
	next
}
section == "[Preferences]" {
	if ($0 ~ /^WebUI[\\]Port=[0-9]+$/)           { split($0, a, "="); old_port = a[2] }
	if ($0 ~ /^WebUI[\\]HTTPS[\\]Enabled=true$/)  old_https = "true"
	next
}
END {
	# qBittorrent 首次启动会把 [Preferences] 下的 WebUI\* 键迁移到独立的 [WebUI]
	# 段（见 [Meta] MigrationVersion），两种布局都要认，迁移后的那份优先。
	port = (new_port != "") ? new_port : old_port
	https = (new_port != "") ? new_https : old_https

	if (port != "")
		print "port=" port

	print "https=" (https == "true" ? "true" : "false")
}
' "$conf"
