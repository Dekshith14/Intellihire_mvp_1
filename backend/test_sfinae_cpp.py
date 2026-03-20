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
    int solution(vector<int>& arr) {
        return arr.size() * 2;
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
    string rawInput = "[1, 2, 3]";
    Solution sol;
    
    if constexpr (is_invocable_v<decltype(&Solution::solution), Solution&, vector<int>&>) {
        auto input = _parse_int_vec(rawInput);
        _print_result(sol.solution(input));
    }
    else if constexpr (is_invocable_v<decltype(&Solution::solution), Solution&, vector<int>>) {
        auto input = _parse_int_vec(rawInput);
        _print_result(sol.solution(input));
    }
    else if constexpr (is_invocable_v<decltype(&Solution::solution), Solution&, string&>) {
        _print_result(sol.solution(rawInput));
    }
    else if constexpr (is_invocable_v<decltype(&Solution::solution), Solution&, string>) {
        _print_result(sol.solution(rawInput));
    }
    else if constexpr (is_invocable_v<decltype(&Solution::solution), Solution&, int>) {
        _print_result(sol.solution(stoi(rawInput)));
    }
    else {
        cerr << "Unsupported signature" << endl;
        return 1;
    }
    return 0;
}
"""

with open("test_sfinae_cpp.cpp", "w") as f:
    f.write(cpp_harness)

print("Compiling C++...")
cc = subprocess.run(["g++", "-std=c++17", "test_sfinae_cpp.cpp"], capture_output=True, text=True)
if cc.returncode != 0:
    print(cc.stderr)
else:
    print("Running C++")
    rr = subprocess.run(["./a.exe" if os.name == 'nt' else "./a.out"], capture_output=True, text=True)
    print("OUT:", rr.stdout)
    print("ERR:", rr.stderr)

