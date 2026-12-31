import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;

import '../../core/session/gateway_session_provider.dart';
import '../../core/session/session.dart';
import '../../core/theme/app_theme.dart';
import 'widgets/auth_header.dart';
import 'widgets/login_form.dart' show validateAuthEmail;

class PasswordRecoveryPage extends StatefulWidget {
  const PasswordRecoveryPage({this.provider, super.key});

  final PasswordRecoveryProvider? provider;

  @override
  State<PasswordRecoveryPage> createState() => _PasswordRecoveryPageState();
}

enum _Step { email, reset, done }

class _PasswordRecoveryPageState extends State<PasswordRecoveryPage> {
  final _form = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _temporary = TextEditingController();
  final _password = TextEditingController();
  final _confirmation = TextEditingController();
  http.Client? _transport;
  late final _provider = widget.provider ??
      GatewaySessionProvider(transport: _transport = http.Client());
  _Step _step = _Step.email;
  late PasswordRecoveryMode _mode;
  bool _busy = false;
  bool _resending = false;
  bool _resent = false;
  String? _error;

  @override
  void dispose() {
    _transport?.close();
    _email.dispose();
    _temporary.dispose();
    _password.dispose();
    _confirmation.dispose();
    super.dispose();
  }

  void _clearSecrets() {
    _temporary.clear();
    _password.clear();
    _confirmation.clear();
  }

  String _message(Object error) {
    if (error is SessionException) {
      if (error.statusCode == 429) {
        return 'Bạn đã yêu cầu quá nhiều lần. Vui lòng thử lại sau.';
      }
      if (error.isNetworkError) {
        return _step == _Step.reset && !_resending
            ? 'Mất kết nối. Nếu chưa đăng nhập được bằng mật khẩu mới, hãy chọn Gửi lại email.'
            : 'Không thể kết nối. Vui lòng thử lại.';
      }
      switch (error.code) {
        case 'AUTH_RECOVERY_INVALID':
          return 'Mật khẩu tạm thời không đúng hoặc đã hết hạn. Hãy kiểm tra lại hoặc chọn Gửi lại email.';
        case 'AUTH_PASSWORD_UPDATE_FAILED':
          return 'Hãy chọn Gửi lại email rồi thử một mật khẩu mới khác.';
        case 'AUTH_PASSWORD_RECOVERY_NOT_CONFIGURED':
          return 'Chức năng cấp lại mật khẩu chưa được cấu hình. Vui lòng liên hệ phòng khám.';
      }
      if (error.statusCode == 400 && _step == _Step.email) {
        return 'Vui lòng kiểm tra lại địa chỉ email.';
      }
    }
    return 'Chưa thể xử lý yêu cầu. Vui lòng thử lại sau.';
  }

  Future<void> _submit({bool resend = false}) async {
    if (_busy || (!resend && !_form.currentState!.validate())) return;
    FocusScope.of(context).unfocus();
    setState(() {
      _busy = true;
      _resending = resend;
      _resent = false;
      _error = null;
    });
    try {
      if (_step == _Step.email || resend) {
        _mode = await _provider.requestPasswordRecovery(_email.text.trim());
        if (!mounted) return;
        _temporary.clear();
        setState(() {
          _step = _Step.reset;
          _resent = resend;
        });
      } else {
        await _provider.resetPassword(
          mode: _mode,
          email: _email.text.trim(),
          temporaryPassword: _temporary.text.trim(),
          newPassword: _password.text,
          confirmPassword: _confirmation.text,
        );
        if (!mounted) return;
        _clearSecrets();
        setState(() => _step = _Step.done);
      }
    } catch (error) {
      if (mounted) setState(() => _error = _message(error));
    } finally {
      if (mounted) {
        setState(() {
          _busy = false;
          _resending = false;
        });
      }
    }
  }

  Widget _action(String label, VoidCallback onPressed) {
    return TextButton(
      style: TextButton.styleFrom(minimumSize: const Size(48, 48)),
      onPressed: _busy ? null : onPressed,
      child: Text(label),
    );
  }

  @override
  Widget build(BuildContext context) {
    final reset = _step == _Step.reset;
    final done = _step == _Step.done;
    return PopScope(
      canPop: !_busy,
      child: Scaffold(
        backgroundColor: ClinicColors.card,
        body: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.all(24),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 400),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const AuthHeader(compact: true),
                    const SizedBox(height: 24),
                    if (done)
                      const Icon(Icons.check_circle_outline,
                          size: 40, color: ClinicColors.success)
                    else
                      Text('Bước ${reset ? 2 : 1} / 2',
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                              color: ClinicColors.primaryDark,
                              fontWeight: FontWeight.w600)),
                    const SizedBox(height: 8),
                    Semantics(
                      header: true,
                      liveRegion: true,
                      child: Text(
                          switch (_step) {
                            _Step.email => 'Quên mật khẩu?',
                            _Step.reset => 'Đặt lại mật khẩu',
                            _Step.done => 'Đã đặt lại mật khẩu',
                          },
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                              fontSize: 22,
                              fontWeight: FontWeight.w700,
                              color: ClinicColors.ink)),
                    ),
                    const SizedBox(height: 8),
                    Text(
                        switch (_step) {
                          _Step.email =>
                            'Nhập email đã đăng ký để nhận mật khẩu tạm thời.',
                          _Step.reset =>
                            'Nếu ${_email.text.trim()} đã đăng ký, bạn sẽ nhận được mật khẩu tạm thời. Hãy kiểm tra cả thư rác.',
                          _Step.done =>
                            'Bạn có thể đăng nhập bằng mật khẩu mới.',
                        },
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                            fontSize: 15,
                            height: 1.45,
                            color: ClinicColors.muted)),
                    const SizedBox(height: 24),
                    if (done)
                      FilledButton(
                        onPressed: () =>
                            Navigator.pop(context, _email.text.trim()),
                        child: const Text('Quay lại đăng nhập'),
                      )
                    else ...[
                      Form(
                        key: _form,
                        autovalidateMode: AutovalidateMode.onUnfocus,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            if (!reset)
                              TextFormField(
                                controller: _email,
                                enabled: !_busy,
                                decoration: const InputDecoration(
                                    labelText: 'Email',
                                    prefixIcon: Icon(Icons.mail_outline)),
                                keyboardType: TextInputType.emailAddress,
                                autofillHints: const [AutofillHints.email],
                                textInputAction: TextInputAction.send,
                                onFieldSubmitted: (_) => _submit(),
                                validator: (value) =>
                                    (value?.trim().length ?? 0) > 254
                                        ? 'Email tối đa 254 ký tự.'
                                        : validateAuthEmail(value),
                              )
                            else ...[
                              _SecretField(
                                label: 'Mật khẩu tạm thời',
                                controller: _temporary,
                                enabled: !_busy,
                                temporary: true,
                                validator: (text) {
                                  final token = text?.trim() ?? '';
                                  if (_mode == PasswordRecoveryMode.emailOtp &&
                                      !RegExp(r'^[0-9]{6,10}$')
                                          .hasMatch(token)) {
                                    return 'Nhập dãy số trong email.';
                                  }
                                  return token.isEmpty || token.length > 512
                                      ? 'Nhập mật khẩu tạm thời trong email.'
                                      : null;
                                },
                              ),
                              const SizedBox(height: 16),
                              _SecretField(
                                label: 'Mật khẩu mới',
                                controller: _password,
                                enabled: !_busy,
                                hint: 'Dùng từ 8 đến 128 ký tự.',
                                validator: (text) => text == null ||
                                        text.length < 8 ||
                                        text.length > 128
                                    ? 'Mật khẩu mới phải có từ 8 đến 128 ký tự.'
                                    : null,
                              ),
                              const SizedBox(height: 16),
                              _SecretField(
                                label: 'Xác nhận mật khẩu mới',
                                controller: _confirmation,
                                enabled: !_busy,
                                onDone: () => _submit(),
                                validator: (text) => text == null ||
                                        text.isEmpty ||
                                        text != _password.text
                                    ? 'Nhập lại đúng mật khẩu mới.'
                                    : null,
                              ),
                            ],
                          ],
                        ),
                      ),
                      if (_error != null || _resent) ...[
                        const SizedBox(height: 16),
                        Semantics(
                          liveRegion: true,
                          child: Text(
                              _error ??
                                  'Đã yêu cầu gửi lại. Hãy dùng email mới nhất.',
                              style: TextStyle(
                                  color: _error == null
                                      ? ClinicColors.success
                                      : ClinicColors.danger)),
                        ),
                      ],
                      const SizedBox(height: 24),
                      FilledButton(
                        onPressed: _busy ? null : () => _submit(),
                        child: _busy && !_resending
                            ? const SizedBox.square(
                                dimension: 20,
                                child: CircularProgressIndicator(
                                    strokeWidth: 2,
                                    semanticsLabel: 'Đang xử lý'))
                            : Text(reset
                                ? 'Đặt lại mật khẩu'
                                : 'Gửi mật khẩu tạm thời'),
                      ),
                      const SizedBox(height: 8),
                      if (reset)
                        Wrap(
                          alignment: WrapAlignment.spaceBetween,
                          children: [
                            _action('Đổi email', () {
                              _clearSecrets();
                              setState(() {
                                _step = _Step.email;
                                _error = null;
                                _resent = false;
                              });
                            }),
                            _action(_resending ? 'Đang gửi…' : 'Gửi lại email',
                                () => _submit(resend: true)),
                          ],
                        ),
                      _action(
                          'Quay lại đăng nhập', () => Navigator.pop(context)),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _SecretField extends StatefulWidget {
  const _SecretField({
    required this.controller,
    required this.label,
    required this.enabled,
    required this.validator,
    this.temporary = false,
    this.hint,
    this.onDone,
  });

  final TextEditingController controller;
  final String label;
  final String? hint;
  final bool enabled;
  final bool temporary;
  final FormFieldValidator<String> validator;
  final VoidCallback? onDone;

  @override
  State<_SecretField> createState() => _SecretFieldState();
}

class _SecretFieldState extends State<_SecretField> {
  bool _hidden = true;

  @override
  Widget build(BuildContext context) {
    return TextFormField(
      controller: widget.controller,
      enabled: widget.enabled,
      obscureText: _hidden,
      autocorrect: false,
      enableSuggestions: false,
      autofillHints: [
        widget.temporary ? AutofillHints.oneTimeCode : AutofillHints.newPassword
      ],
      textInputAction:
          widget.onDone == null ? TextInputAction.next : TextInputAction.done,
      onFieldSubmitted: widget.onDone == null ? null : (_) => widget.onDone!(),
      validator: widget.validator,
      decoration: InputDecoration(
        labelText: widget.label,
        helperText: widget.hint,
        errorMaxLines: 3,
        suffixIcon: IconButton(
          tooltip: '${_hidden ? "Hiện" : "Ẩn"} ${widget.label.toLowerCase()}',
          onPressed:
              widget.enabled ? () => setState(() => _hidden = !_hidden) : null,
          icon: Icon(_hidden
              ? Icons.visibility_off_outlined
              : Icons.visibility_outlined),
        ),
      ),
    );
  }
}
