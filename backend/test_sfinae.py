import traceback
import subprocess
import os
import sys

cpp_harness = """
#include <iostream>
#include <vector>
#include <string>
#include <sstream>
#include <algorithm>
#include <type_traits>

using namespace std;

class Solution {
public:
    int solution(int x) {
        return x * 2;
    }
};

template<typename T> void _print_result(const T& val) { cout << val << endl; }
template<typename T> void _print_result(const vector<T>& val) {
    cout << "[";
    for(size_t i=0; i<val.size(); ++i) cout << val[i] << (i==val.size()-1?"":",");
    cout << "]" << endl;
}

vector<int> _parse_int_vec(string s) {
    vector<int> res;
    if (s.empty()) return res;
    s.erase(remove(s.begin(), s.end(), '['), s.end());
    s.erase(remove(s.begin(), s.end(), ']'), s.end());
    replace(s.begin(), s.end(), ',', ' ');
    stringstream ss(s);
    int temp;
    while (ss >> temp) res.push_back(temp);
    return res;
}

int main() {
    string rawInput = "5";
    Solution sol;
    
    if constexpr (is_invocable_v<decltype(&Solution::solution), Solution, vector<int>>) {
        auto input = _parse_int_vec(rawInput);
        _print_result(sol.solution(input));
    }
    else if constexpr (is_invocable_v<decltype(&Solution::solution), Solution, string>) {
        _print_result(sol.solution(rawInput));
    }
    else if constexpr (is_invocable_v<decltype(&Solution::solution), Solution, int>) {
        _print_result(sol.solution(stoi(rawInput)));
    }
    else {
        cerr << "Unsupported signature" << endl;
        return 1;
    }
    return 0;
}
"""

with open("test_sfinae.cpp", "w") as f:
    f.write(cpp_harness)

print("Compiling C++...")
cc = subprocess.run(["g++", "-std=c++17", "test_sfinae.cpp"], capture_output=True, text=True)
if cc.returncode != 0:
    print(cc.stderr)
else:
    print("Running C++")
    rr = subprocess.run(["./a.exe" if os.name == 'nt' else "./a.out"], capture_output=True, text=True)
    print("OUT:", rr.stdout)
    print("ERR:", rr.stderr)


java_harness = """
import java.util.*;
import java.util.stream.*;
import java.lang.reflect.*;

class Solution {
    public int solution(int x) {
        return x * 2;
    }
}

public class Main {
    public static void main(String[] args) {
        try {
            String rawInput = "5";
            Solution sol = new Solution();
            
            Method method = Arrays.stream(Solution.class.getMethods())
                .filter(m -> m.getName().equals("solution"))
                .findFirst()
                .orElse(null);
                
            if (method == null) {
                System.err.println("No 'solution' method found");
                System.exit(1);
            }
            
            Class<?>[] pTypes = method.getParameterTypes();
            Object arg = null;
            if (pTypes.length > 0) {
                Class<?> pt = pTypes[0];
                if (pt == int[].class) {
                    String content = rawInput.replace("[", "").replace("]", "").trim();
                    if (content.isEmpty()) {
                        arg = new int[0];
                    } else {
                        arg = Arrays.stream(content.split(","))
                                    .map(String::trim)
                                    .mapToInt(Integer::parseInt)
                                    .toArray();
                    }
                } else if (pt == String[].class) {
                    String content = rawInput.replace("[", "").replace("]", "").trim();
                    if (content.isEmpty()) {
                        arg = new String[0];
                    } else {
                        arg = Arrays.stream(content.split(","))
                                    .map(String::trim)
                                    .toArray(String[]::new);
                    }
                } else if (pt == int.class || pt == Integer.class) {
                    arg = Integer.parseInt(rawInput);
                } else {
                    arg = rawInput;
                }
            }
            
            Object result = (pTypes.length > 0) ? method.invoke(sol, arg) : method.invoke(sol);
            System.out.println(result);
            
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
"""

with open("Main.java", "w") as f:
    f.write(java_harness)
    
print("Compiling Java...")
cc = subprocess.run(["javac", "Main.java"], capture_output=True, text=True)
if cc.returncode != 0:
    print(cc.stderr)
else:
    print("Running Java")
    rr = subprocess.run(["java", "Main"], capture_output=True, text=True)
    print("OUT:", rr.stdout)
    print("ERR:", rr.stderr)

