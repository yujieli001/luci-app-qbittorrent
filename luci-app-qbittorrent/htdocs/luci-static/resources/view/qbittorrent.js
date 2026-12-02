'use strict';
'require form';
'require poll';
'require rpc';
'require uci';
'require view';

var callServiceList = rpc.declare({
	object: 'service',
	method: 'list',
	params: ['name'],
	expect: { '': {} }
});

/* rpcd's file.exec takes the program in "command", not "path"; "env" is left
 * out on purpose, rpcd refuses exec calls carrying both a session and an env. */
var callWebUIInfo = rpc.declare({
	object: 'file',
	method: 'exec',
	params: [ 'command', 'params' ],
	expect: { }
});

function getServiceStatus() {
	return L.resolveDefault(callServiceList('qbittorrent'), {}).then(function (res) {
		var isRunning = false;
		try {
			isRunning = res['qbittorrent']['instances']['instance1']['running'];
		} catch (e) { }
		return isRunning;
	});
}

/*
 * The effective WebUI port and HTTPS toggle live in qBittorrent's own
 * configuration file (changed via "Options -> WebUI" in the qBittorrent
 * WebUI), not in the UCI configuration, so the status page and the
 * "Open Web Interface" button have to read them from there.
 *
 * The file location depends on the UCI profile_dir, which is user
 * editable, so it cannot be covered by a fixed rpcd ACL path - a
 * non-default profile_dir (or a symlinked one, since rpcd re-checks the
 * realpath) would silently deny the read and leave the button on the
 * default port. webui-info.sh resolves the path itself and only that
 * script is granted "exec" by the ACL. It prints the parsed values, so
 * neither the qBittorrent config layout ([Preferences] holding WebUI\*
 * keys, or the migrated dedicated [WebUI] section) nor its escaping
 * concerns this view.
 */
function getWebUIConfig() {
	return L.resolveDefault(callWebUIInfo('/usr/share/luci-app-qbittorrent/webui-info.sh', []), {}).then(function (res) {
		var conf = { port: null, https: false };
		var out = res.stdout || '';
		var m = out.match(/^port=(\d+)$/m);

		if (m)
			conf.port = m[1];

		conf.https = /^https=true$/m.test(out);

		return conf;
	});
}

function getWebUIUrl(webport, webhttps) {
	return '%s//%s:%s/'.format(webhttps ? 'https:' : 'http:', window.location.hostname, webport);
}

function renderStatus(isRunning, webport, webhttps) {
	var spanTemp = '<em><span style="color:%s"><strong>%s %s</strong></span></em>';
	var renderHTML;
	if (isRunning) {
		var button = String.format('<input class="cbi-button-reload" type="button" style="margin-left: 50px" value="%s" onclick="window.open(\'%s\')">',
			_('Open Web Interface'), getWebUIUrl(webport, webhttps));
		renderHTML = spanTemp.format('green', _('qBittorrent'), _('RUNNING')) + button;
	} else {
		renderHTML = spanTemp.format('red', _('qBittorrent'), _('NOT RUNNING'));
	}

	return renderHTML;
}

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('qbittorrent'),
			getWebUIConfig()
		]);
	},

	render: function(data) {
		var m, s, o;
		var webui = data[1];
		var webport = webui.port || '8080';
		var webhttps = webui.https;

		m = new form.Map('qbittorrent', _('qBittorrent'),
			_('qBittorrent is a cross-platform free and open-source BitTorrent client. Default username & password: admin / adminadmin'));

		s = m.section(form.TypedSection);
		s.anonymous = true;
		s.render = function () {
			poll.add(function () {
				return L.resolveDefault(getServiceStatus()).then(function (res) {
					var view = document.getElementById('service_status');
					view.innerHTML = renderStatus(res, webport, webhttps);
				});
			});

			return E('div', { class: 'cbi-section', id: 'status_bar' }, [
					E('p', { id: 'service_status' }, _('Collecting data...'))
			]);
		}

		/* Match by section type instead of by section name: setups upgraded from
		 * older releases carry an anonymous section (`config qbittorrent`), which
		 * NamedSection('config') cannot resolve - it blindly yields the literal
		 * id, so no option of this section renders at all there.
		 */
		s = m.section(form.TypedSection, 'qbittorrent');
		s.anonymous = true;

		o = s.option(form.Flag, 'enabled', _('Enable'));
		o.default = o.disabled;
		o.rmempty = false;

		o = s.option(form.DummyValue, '_webui_url', _('WebUI Address'));
		o.cfgvalue = function() {
			return getWebUIUrl(webport, webhttps);
		};
		o.description = _('The WebUI port and HTTPS settings are managed within the qBittorrent WebUI itself (Options -> WebUI). Changes take effect after restarting qBittorrent.');

		o = s.option(form.Value, 'profile_dir', _('Configuration files Path'));
		o.default = '/etc/qbittorrent';
		o.rmempty = false;

		return m.render();
	}
});
