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

var callFileRead = rpc.declare({
	object: 'file',
	method: 'read',
	params: [ 'path' ],
	expect: { data: '' }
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
 * WebUI), not in the UCI configuration. Read that file so the status
 * page and the "Open Web Interface" button always reflect the URL the
 * user actually configured in qBittorrent.
 *
 * Two on-disk layouts have to be understood, since qBittorrent migrates
 * its settings on startup (see [Meta] MigrationVersion):
 *
 *   - old: `[Preferences]` section holding `WebUI\Port` / `WebUI\HTTPS\Enabled`
 *   - new: dedicated `[WebUI]` section holding plain `Port` / `HTTPS\Enabled`
 *
 * Both are matched while tracking the current section, because unrelated
 * sections contain similarly named keys (`Session\Port`, `Advanced\trackerPort`)
 * which a section agnostic pattern would pick up. The migrated `[WebUI]`
 * section takes precedence when both are present.
 */
function parseWebUIConf(text) {
	var section = null;
	var webui = { port: null, https: false };
	var legacy = { port: null, https: false };
	var lines = text.split(/\r?\n/);

	for (var i = 0; i < lines.length; i++) {
		var line = lines[i].replace(/^\s+|\s+$/g, '');

		if (/^\[.+\]$/.test(line)) {
			section = line.substring(1, line.length - 1);
			continue;
		}

		if (section === 'WebUI') {
			var port = line.match(/^Port=(\d+)$/);

			if (port)
				webui.port = port[1];
			else if (/^HTTPS\\Enabled=true$/.test(line))
				webui.https = true;
		}
		else if (section === 'Preferences') {
			var legacyPort = line.match(/^WebUI\\Port=(\d+)$/);

			if (legacyPort)
				legacy.port = legacyPort[1];
			else if (/^WebUI\\HTTPS\\Enabled=true$/.test(line))
				legacy.https = true;
		}
	}

	return (webui.port !== null) ? webui : legacy;
}

function getWebUIConfig(profileDir) {
	return L.resolveDefault(callFileRead('%s/qBittorrent/config/qBittorrent.conf'.format(profileDir)), '').then(function (res) {
		return parseWebUIConf(res);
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
		return uci.load('qbittorrent').then(function() {
			var profileDir = uci.get('qbittorrent', 'config', 'profile_dir') || '/etc/qbittorrent';
			return getWebUIConfig(profileDir);
		});
	},

	render: function(webui) {
		var m, s, o;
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

		s = m.section(form.NamedSection, 'config', 'qbittorrent');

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
