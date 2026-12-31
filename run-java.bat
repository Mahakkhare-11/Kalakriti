@echo off
cd /d "%~dp0"
echo Compiling KalaKriti Java 25 Backend...
javac -cp "backend-java\lib\*" -d "backend-java\out" backend-java\src\com\kalakriti\*.java
if errorlevel 1 (
  echo Compilation failed!
  pause
  exit /b 1
)
echo Starting KalaKriti Java Server at http://127.0.0.1:8080 ...
java --enable-native-access=ALL-UNNAMED -cp "backend-java\out;backend-java\lib\*" com.kalakriti.Main .
