import os
from pathlib import Path
import shutil
import subprocess

root = Path(__file__).resolve().parent.parent
output = root / "build" / "host_tests"
output.mkdir(parents=True, exist_ok=True)
compiler = os.environ.get("CC", "cl" if os.name == "nt" else "cc")
if shutil.which(compiler) is None:
    raise SystemExit("Native C compiler not found; run from a Developer Command Prompt or set CC.")
source = root / "tests" / "test_pipeline.c"
includes = [root / "tests" / "host_stubs", root / "include"]
exe = output / ("test_pipeline.exe" if os.name == "nt" else "test_pipeline")
if Path(compiler).stem.lower() == "cl":
    command = [compiler, "/nologo", "/std:c11", "/W4", "/WX", "/Od", "/Zi", "/utf-8",
               *["/I" + str(path) for path in includes], str(source), "/Fe:" + str(exe),
               "/Fo:" + str(output / "test_pipeline.obj"), "/Fd:" + str(output / "test_pipeline.pdb")]
else:
    command = [compiler, "-std=c11", "-Wall", "-Wextra", "-Werror", "-O0", "-g",
               *["-I" + str(path) for path in includes], str(source), "-lm", "-o", str(exe)]
subprocess.run(command, cwd=output, check=True)
subprocess.run([str(exe)], cwd=output, check=True)
