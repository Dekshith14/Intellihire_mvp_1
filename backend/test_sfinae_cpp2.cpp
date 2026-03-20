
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
    
    auto dispatch = [&](auto& s) {
        if constexpr (is_invocable_v<decltype(&std::remove_reference_t<decltype(s)>::solution), decltype(s), vector<int>&>) {
            auto input = _parse_int_vec(rawInput);
            _print_result(s.solution(input));
        }
        else if constexpr (is_invocable_v<decltype(&std::remove_reference_t<decltype(s)>::solution), decltype(s), vector<int>>) {
            auto input = _parse_int_vec(rawInput);
            _print_result(s.solution(input));
        }
        else if constexpr (is_invocable_v<decltype(&std::remove_reference_t<decltype(s)>::solution), decltype(s), string&>) {
            _print_result(s.solution(rawInput));
        }
        else if constexpr (is_invocable_v<decltype(&std::remove_reference_t<decltype(s)>::solution), decltype(s), string>) {
            _print_result(s.solution(rawInput));
        }
        else if constexpr (is_invocable_v<decltype(&std::remove_reference_t<decltype(s)>::solution), decltype(s), int>) {
            _print_result(s.solution(stoi(rawInput)));
        }
        else {
            cerr << "Unsupported signature" << endl;
            exit(1);
        }
    };
    dispatch(sol);
    return 0;
}
