"""Linux QA wrapper: block sockets for the CLI and all child processes."""
import ctypes as c, errno, os, socket, sys
lib=c.CDLL('libseccomp.so.2')
lib.seccomp_init.argtypes=[c.c_uint32]
lib.seccomp_init.restype=c.c_void_p
lib.seccomp_rule_add.argtypes=[c.c_void_p,c.c_uint32,c.c_int,c.c_uint]
lib.seccomp_load.argtypes=[c.c_void_p]
lib.seccomp_syscall_resolve_name.argtypes=[c.c_char_p]
ctx=lib.seccomp_init(0x7fff0000)
for syscall in (b'socket',b'socketpair',b'connect'):
    assert lib.seccomp_rule_add(ctx,0x50000|errno.EPERM,lib.seccomp_syscall_resolve_name(syscall),0)==0
assert lib.seccomp_load(ctx)==0
try:
    socket.socket()
except PermissionError:
    os.execv(sys.executable,[sys.executable,'-m','cell_offline',*sys.argv[1:]])
raise AssertionError('network socket block failed')
