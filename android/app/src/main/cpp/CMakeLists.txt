cmake_minimum_required(VERSION 3.18)
project(varapty C)
add_library(varapty SHARED pty.c)
target_compile_options(varapty PRIVATE -Os -Wall -Wextra -Werror -fvisibility=hidden)
# Phones with 16 KB memory pages refuse libraries laid out for 4 KB.
target_link_options(varapty PRIVATE -Wl,-z,max-page-size=16384 -Wl,--build-id=none)
